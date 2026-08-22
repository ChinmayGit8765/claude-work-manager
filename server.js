const express = require('express');
const http = require('http');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');

const store = require('./lib/store');
const gitlib = require('./lib/git');
const { ClaudeSession } = require('./lib/claude');

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true });

const PORT = process.env.PORT || 7777;
app.use(express.json({ limit: '2mb' }));

// ---- auth ------------------------------------------------------------------
// If a password is set (env var wins over config), every API/WS call must
// present it. This is what locks a personal instance to its owner.
function requiredKey() {
  return process.env.WORKMGR_PASSWORD || store.state.settings.password || '';
}
function authed(req) {
  const key = requiredKey();
  if (!key) return true;
  return req.headers['x-workmgr-key'] === key;
}
app.use((req, res, next) => {
  if (req.method === 'GET' && !req.path.startsWith('/api/')) return next();
  if (req.path === '/api/login') return next();
  if (!authed(req)) return res.status(401).json({ error: 'unauthorized' });
  next();
});

app.use(express.static(path.join(__dirname, 'public')));

// Personal overlay CSS (gitignored private/custom.css), empty if not present
app.get('/custom.css', (req, res) => {
  const overlay = store.privateOverlay();
  res.type('text/css').send(overlay.css || '/* no private overlay */');
});

app.post('/api/login', (req, res) => {
  const key = requiredKey();
  if (!key) return res.json({ ok: true, required: false });
  if ((req.body && req.body.key) === key) return res.json({ ok: true, required: true });
  res.status(401).json({ ok: false, error: 'wrong key' });
});

// ---- websocket -------------------------------------------------------------
server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname !== '/ws') return socket.destroy();
  const key = requiredKey();
  if (key && url.searchParams.get('key') !== key) return socket.destroy();
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});

function broadcast(type, data) {
  const msg = JSON.stringify({ type, ...data });
  for (const client of wss.clients) {
    if (client.readyState === 1) client.send(msg);
  }
}

// ---- session management ----------------------------------------------------
const live = new Map(); // session id -> ClaudeSession

function sessionSummary(meta) {
  const proc = live.get(meta.id);
  return { ...meta, status: proc ? proc.status : 'stopped' };
}
function allSummaries() {
  return store.sessions.map(sessionSummary);
}
function pushSessions() {
  broadcast('sessions', { sessions: allSummaries() });
}

function attach(meta) {
  const s = new ClaudeSession({
    id: meta.id,
    cwd: meta.cwd,
    model: meta.model,
    permissionMode: meta.permissionMode,
    claudePath: store.state.settings.claudePath || 'claude',
    claudeSessionId: meta.claudeSessionId
  });
  s.on('event', (ev) => {
    store.appendEvent(meta.id, ev);
    if (ev.type === 'system' && ev.subtype === 'init') {
      meta.claudeSessionId = ev.session_id;
      meta.model = ev.model || meta.model;
      store.saveSessions();
    }
    if (ev.type === 'assistant' && ev.message && Array.isArray(ev.message.content)) {
      const textBlock = ev.message.content.find(b => b.type === 'text' && b.text);
      if (textBlock) meta.snippet = textBlock.text.slice(0, 140);
    }
    if (ev.type === 'result') {
      const cost = ev.total_cost_usd || ev.cost_usd || 0;
      meta.totalCost = (meta.totalCost || 0) + cost;
      meta.lastActivity = Date.now();
      store.saveSessions();
    }
    if (ev.type === 'user-input') {
      meta.lastActivity = Date.now();
      store.saveSessions();
    }
    broadcast('event', { sessionId: meta.id, event: ev });
  });
  s.on('status', pushSessions);
  live.set(meta.id, s);
  return s;
}

// ---- state -----------------------------------------------------------------
app.get('/api/state', (req, res) => {
  const overlay = store.privateOverlay();
  const settings = { ...store.state.settings, ...(overlay.settings || {}) };
  delete settings.password;
  res.json({
    settings,
    passwordSet: !!requiredKey(),
    projects: store.state.projects,
    widgets: store.state.widgets,
    sessions: allSummaries()
  });
});

app.put('/api/settings', (req, res) => {
  const allowed = ['accent', 'defaultModel', 'defaultPermissionMode', 'claudePath', 'password', 'instanceName'];
  for (const k of allowed) {
    if (k in req.body) store.state.settings[k] = req.body[k];
  }
  store.save();
  res.json({ ok: true });
});

// ---- projects --------------------------------------------------------------
app.post('/api/projects', async (req, res) => {
  const input = path.resolve(req.body.path || '');
  if (!(await gitlib.isGitRepo(input))) return res.status(400).json({ error: 'Not a git repository: ' + input });
  // Always store the repo root, even if the user pointed at a subdirectory.
  const p = await gitlib.repoRoot(input);
  if (store.state.projects.some(x => path.resolve(x.path) === p)) {
    return res.status(400).json({ error: 'Project already added' });
  }
  const proj = { id: crypto.randomUUID().slice(0, 8), name: req.body.name || path.basename(p), path: p };
  store.state.projects.push(proj);
  store.save();
  res.json(proj);
});

app.delete('/api/projects/:id', (req, res) => {
  store.state.projects = store.state.projects.filter(p => p.id !== req.params.id);
  store.save();
  res.json({ ok: true });
});

function getProject(req, res) {
  const proj = store.state.projects.find(p => p.id === req.params.id);
  if (!proj) res.status(404).json({ error: 'project not found' });
  return proj;
}

app.get('/api/projects/:id/worktrees', async (req, res) => {
  const proj = getProject(req, res); if (!proj) return;
  try {
    res.json({ worktrees: await gitlib.listWorktrees(proj.path) });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/projects/:id/branches', async (req, res) => {
  const proj = getProject(req, res); if (!proj) return;
  try {
    res.json({ branches: await gitlib.branches(proj.path) });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/projects/:id/worktrees', async (req, res) => {
  const proj = getProject(req, res); if (!proj) return;
  try {
    const wt = await gitlib.createWorktree(proj.path, req.body.name, { base: req.body.base, branch: req.body.branch });
    res.json(wt);
  } catch (e) { res.status(400).json({ error: e.message }); }
});

app.post('/api/projects/:id/worktrees/remove', async (req, res) => {
  const proj = getProject(req, res); if (!proj) return;
  try {
    await gitlib.removeWorktree(proj.path, req.body.path, !!req.body.force);
    res.json({ ok: true });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// ---- git actions -----------------------------------------------------------
const gitActions = {
  status: (p) => gitlib.status(p),
  log: (p) => gitlib.log(p),
  diff: (p) => gitlib.diff(p),
  push: (p) => gitlib.push(p),
  pull: (p) => gitlib.pull(p)
};
app.post('/api/git/:action', async (req, res) => {
  const dir = req.body.path;
  try {
    if (req.params.action === 'commit') {
      return res.json({ result: await gitlib.commitAll(dir, req.body.message) });
    }
    const fn = gitActions[req.params.action];
    if (!fn) return res.status(404).json({ error: 'unknown action' });
    res.json({ result: await fn(dir) });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// ---- sessions --------------------------------------------------------------
app.get('/api/sessions', (req, res) => res.json({ sessions: allSummaries() }));

app.post('/api/sessions', async (req, res) => {
  const { projectId, cwd, name, model, permissionMode } = req.body;
  const proj = store.state.projects.find(p => p.id === projectId);
  const dir = cwd || (proj && proj.path);
  if (!dir) return res.status(400).json({ error: 'cwd or projectId required' });
  const meta = {
    id: crypto.randomUUID().slice(0, 8),
    name: name || path.basename(dir),
    projectId: proj ? proj.id : null,
    projectName: proj ? proj.name : '',
    cwd: dir,
    branch: await gitlib.currentBranch(dir),
    model: model || store.state.settings.defaultModel || '',
    permissionMode: permissionMode || store.state.settings.defaultPermissionMode || 'acceptEdits',
    claudeSessionId: null,
    totalCost: 0,
    snippet: '',
    lastActivity: Date.now(),
    created: Date.now()
  };
  store.sessions.push(meta);
  store.saveSessions();
  attach(meta);
  pushSessions();
  res.json(sessionSummary(meta));
});

function getSessionMeta(req, res) {
  const meta = store.sessions.find(s => s.id === req.params.id);
  if (!meta) res.status(404).json({ error: 'session not found' });
  return meta;
}

app.get('/api/sessions/:id/history', (req, res) => {
  const meta = getSessionMeta(req, res); if (!meta) return;
  res.json({ meta: sessionSummary(meta), events: store.readHistory(meta.id) });
});

app.post('/api/sessions/:id/message', (req, res) => {
  const meta = getSessionMeta(req, res); if (!meta) return;
  const text = (req.body.text || '').trim();
  if (!text) return res.status(400).json({ error: 'empty message' });
  let s = live.get(meta.id) || attach(meta);
  try {
    s.send(text);
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/sessions/:id/stop', (req, res) => {
  const meta = getSessionMeta(req, res); if (!meta) return;
  const s = live.get(meta.id);
  if (s) s.stop();
  res.json({ ok: true });
});

app.delete('/api/sessions/:id', (req, res) => {
  const meta = getSessionMeta(req, res); if (!meta) return;
  const s = live.get(meta.id);
  if (s) s.stop();
  live.delete(meta.id);
  const idx = store.sessions.indexOf(meta);
  if (idx >= 0) store.sessions.splice(idx, 1);
  store.saveSessions();
  store.deleteHistory(meta.id);
  pushSessions();
  res.json({ ok: true });
});

// ---- preview widgets -------------------------------------------------------
app.post('/api/widgets', (req, res) => {
  const w = {
    id: crypto.randomUUID().slice(0, 8),
    name: req.body.name || 'Preview',
    port: parseInt(req.body.port, 10) || 3000,
    path: req.body.path || '/'
  };
  store.state.widgets.push(w);
  store.save();
  res.json(w);
});

app.delete('/api/widgets/:id', (req, res) => {
  store.state.widgets = store.state.widgets.filter(w => w.id !== req.params.id);
  store.save();
  res.json({ ok: true });
});

// ---- start -----------------------------------------------------------------
server.listen(PORT, '0.0.0.0', () => {
  console.log('\n  Claude Work Manager running:');
  console.log('    http://localhost:' + PORT);
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name]) {
      if (net.family === 'IPv4' && !net.internal) {
        console.log('    http://' + net.address + ':' + PORT + '  (LAN — use this on your phone)');
      }
    }
  }
  if (!requiredKey()) {
    console.log('\n  ⚠ No password set. Anyone on your network can control this instance.');
    console.log('    Set one in Settings, or start with WORKMGR_PASSWORD=... for a personal locked instance.\n');
  }
});
