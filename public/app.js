/* Claude Work Manager — frontend (no build step) */
'use strict';

const S = {
  key: localStorage.getItem('workmgr-key') || '',
  settings: {}, projects: [], widgets: [], sessions: [],
  view: localStorage.getItem('workmgr-view') || 'sessions',
  activeSession: null,
  ws: null
};

const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- api ----------
async function api(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json', 'x-workmgr-key': S.key },
    body: body ? JSON.stringify(body) : undefined
  });
  if (res.status === 401) { showLogin(); throw new Error('unauthorized'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText);
  return data;
}

function toast(msg, isErr) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'show' + (isErr ? ' err' : '');
  clearTimeout(t._h);
  t._h = setTimeout(() => t.className = '', 3200);
}

// ---------- login ----------
function showLogin() {
  $('#login').classList.remove('hidden');
  $('#login-key').focus();
}
$('#login-btn').onclick = async () => {
  const key = $('#login-key').value;
  try {
    const res = await fetch('/api/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key })
    });
    if (!res.ok) throw new Error();
    S.key = key;
    localStorage.setItem('workmgr-key', key);
    $('#login').classList.add('hidden');
    boot();
  } catch (e) {
    $('#login-err').textContent = 'Wrong key';
  }
};
$('#login-key').addEventListener('keydown', e => { if (e.key === 'Enter') $('#login-btn').click(); });

// ---------- websocket ----------
function connectWS() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const ws = new WebSocket(`${proto}://${location.host}/ws?key=${encodeURIComponent(S.key)}`);
  S.ws = ws;
  ws.onopen = () => $('#conn-dot').classList.add('on');
  ws.onclose = () => {
    $('#conn-dot').classList.remove('on');
    setTimeout(connectWS, 2500);
  };
  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    if (msg.type === 'sessions') {
      S.sessions = msg.sessions;
      if (S.view === 'sessions' && $('#chat').classList.contains('hidden')) render();
      updateChatStatus();
    } else if (msg.type === 'event') {
      if (S.activeSession && msg.sessionId === S.activeSession.id) {
        appendChatEvent(msg.event);
      }
    }
  };
}

// ---------- nav ----------
const NAV = [
  { id: 'sessions', label: 'Sessions', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>' },
  { id: 'worktrees', label: 'Worktrees', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="12" r="3"/><path d="M6 9v6M9 6.5c4 0 6 2 6 5.5"/></svg>' },
  { id: 'previews', label: 'Previews', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="4" width="20" height="14" rx="2"/><path d="M8 21h8M12 18v3"/></svg>' },
  { id: 'settings', label: 'Settings', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>' }
];
function renderNav() {
  $('#nav').innerHTML = NAV.map(n =>
    `<button data-v="${n.id}" class="${S.view === n.id ? 'active' : ''}">${n.icon}<span>${n.label}</span></button>`
  ).join('');
  document.querySelectorAll('#nav button').forEach(b => {
    b.onclick = () => { S.view = b.dataset.v; localStorage.setItem('workmgr-view', S.view); render(); };
  });
}

// ---------- helpers ----------
function timeAgo(ts) {
  if (!ts) return '';
  const d = Date.now() - ts;
  if (d < 60000) return 'just now';
  if (d < 3600000) return Math.floor(d / 60000) + 'm ago';
  if (d < 86400000) return Math.floor(d / 3600000) + 'h ago';
  return Math.floor(d / 86400000) + 'd ago';
}
function fmtCost(c) { return c ? '$' + c.toFixed(c < 0.1 ? 3 : 2) : ''; }
function shortPath(p) {
  const parts = String(p || '').replace(/\\/g, '/').split('/');
  return parts.length > 3 ? '…/' + parts.slice(-3).join('/') : p;
}

// Minimal safe markdown: escape first, then re-introduce structure.
function md(text) {
  let t = esc(text);
  const blocks = [];
  t = t.replace(/```(\w*)\n?([\s\S]*?)```/g, (_, lang, code) => {
    blocks.push(`<pre><code>${code}</code></pre>`);
    return `\u0000${blocks.length - 1}\u0000`;
  });
  t = t.replace(/`([^`\n]+)`/g, '<code>$1</code>');
  t = t.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  t = t.replace(/^### (.*)$/gm, '<strong>$1</strong>');
  t = t.replace(/^## (.*)$/gm, '<strong>$1</strong>');
  t = t.replace(/^# (.*)$/gm, '<strong>$1</strong>');
  t = t.replace(/^[-*] (.*)$/gm, '<li>$1</li>');
  t = t.replace(/(<li>[\s\S]*?<\/li>)(\n(?=<li>))?/g, '$1');
  t = t.replace(/((?:<li>.*<\/li>\n?)+)/g, '<ul>$1</ul>');
  t = t.split(/\n{2,}/).map(p => {
    if (p.startsWith('<ul>') || p.includes('\u0000')) return p;
    return '<p>' + p.replace(/\n/g, '<br>') + '</p>';
  }).join('');
  t = t.replace(/\u0000(\d+)\u0000/g, (_, i) => blocks[+i]);
  return t;
}

// ---------- modal ----------
function openModal(html) {
  $('#modal').innerHTML = html;
  $('#modal-overlay').classList.remove('hidden');
}
function closeModal() { $('#modal-overlay').classList.add('hidden'); }
$('#modal-overlay').addEventListener('click', e => { if (e.target.id === 'modal-overlay') closeModal(); });

// ---------- views ----------
function render() {
  renderNav();
  document.documentElement.style.setProperty('--accent', S.settings.accent || '#e8795a');
  $('#instance-name').textContent = S.settings.instanceName || 'Claude Work Manager';
  const v = $('#view');
  if (S.view === 'sessions') renderSessions(v);
  else if (S.view === 'worktrees') renderWorktrees(v);
  else if (S.view === 'previews') renderPreviews(v);
  else renderSettings(v);
}

// -- sessions view --
function renderSessions(v) {
  const cards = S.sessions
    .slice()
    .sort((a, b) => (b.lastActivity || 0) - (a.lastActivity || 0))
    .map(s => `
      <div class="card tappable" data-open="${s.id}">
        <div class="row">
          <div class="grow">
            <h3>${esc(s.name)}</h3>
            <div class="sub">${esc(s.projectName || '')} ${s.branch ? '· <code>' + esc(s.branch) + '</code>' : ''}</div>
          </div>
          <span class="pill ${s.status}"><span class="dot"></span>${s.status}</span>
        </div>
        ${s.snippet ? `<div class="sub mt" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(s.snippet)}</div>` : ''}
        <div class="row mt">
          <span class="sub grow">${timeAgo(s.lastActivity)}</span>
          <span class="sub">${fmtCost(s.totalCost)}</span>
          <button class="btn sm danger" data-del="${s.id}">Delete</button>
        </div>
      </div>`).join('');

  v.innerHTML = `
    <h2 class="viewtitle">Sessions</h2>
    ${cards || `<div class="empty"><div class="big">⚡</div>No sessions yet.<br>Tap + to spawn a Claude Code session in a worktree.</div>`}
    <button class="fab" id="fab-new">+</button>`;

  v.querySelectorAll('[data-open]').forEach(el => el.onclick = (e) => {
    if (e.target.closest('[data-del]')) return;
    openChat(el.dataset.open);
  });
  v.querySelectorAll('[data-del]').forEach(el => el.onclick = async (e) => {
    e.stopPropagation();
    if (!confirm('Delete this session and its history?')) return;
    await api('DELETE', '/api/sessions/' + el.dataset.del).catch(err => toast(err.message, true));
    S.sessions = S.sessions.filter(x => x.id !== el.dataset.del);
    render();
  });
  $('#fab-new').onclick = () => newSessionModal();
}

// -- new session modal --
async function newSessionModal(prefill = {}) {
  if (!S.projects.length) {
    toast('Add a project first (Settings → Projects)', true);
    S.view = 'settings'; render();
    return;
  }
  const projOpts = S.projects.map(p =>
    `<option value="${p.id}" ${prefill.projectId === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('');
  openModal(`
    <h3>New session</h3>
    <div class="field"><label>Project</label><select id="ns-project">${projOpts}</select></div>
    <div class="field"><label>Where</label><select id="ns-wt"><option>Loading worktrees…</option></select></div>
    <div class="field" id="ns-newwt-field" style="display:none">
      <label>New worktree name (branch wt/&lt;name&gt;)</label>
      <input id="ns-newwt" placeholder="feature-login">
    </div>
    <div class="field"><label>Session name</label><input id="ns-name" placeholder="(auto)"></div>
    <div class="field"><label>Model (blank = CLI default)</label>
      <input id="ns-model" list="models" value="${esc(S.settings.defaultModel || '')}" placeholder="e.g. claude-sonnet-5">
      <datalist id="models">
        <option value="claude-sonnet-5"><option value="claude-opus-5"><option value="claude-haiku-4-5">
      </datalist>
    </div>
    <div class="field"><label>Permissions</label>
      <select id="ns-perm">
        <option value="acceptEdits">acceptEdits — auto-accept file edits (recommended)</option>
        <option value="plan">plan — read-only planning</option>
        <option value="default">default — deny anything unapproved</option>
        <option value="bypassPermissions">bypassPermissions — YOLO, skip all prompts</option>
      </select>
    </div>
    <div class="modal-actions">
      <button class="btn" id="ns-cancel">Cancel</button>
      <button class="btn primary" id="ns-create">Spawn</button>
    </div>`);
  $('#ns-perm').value = S.settings.defaultPermissionMode || 'acceptEdits';
  $('#ns-cancel').onclick = closeModal;

  async function loadWts() {
    const pid = $('#ns-project').value;
    const sel = $('#ns-wt');
    sel.innerHTML = '<option>Loading…</option>';
    try {
      const { worktrees } = await api('GET', `/api/projects/${pid}/worktrees`);
      sel.innerHTML = worktrees.map(w =>
        `<option value="${esc(w.path)}" ${prefill.cwd === w.path ? 'selected' : ''}>${w.isMain ? '★ main repo' : esc(w.branch || w.path.split(/[\\/]/).pop())}${w.changes > 0 ? ' (' + w.changes + ' changed)' : ''}</option>`
      ).join('') + '<option value="__new__">＋ spawn new worktree…</option>';
      if (prefill.newWorktree) sel.value = '__new__';
      sel.onchange = () => {
        $('#ns-newwt-field').style.display = sel.value === '__new__' ? '' : 'none';
      };
      sel.onchange();
    } catch (e) {
      sel.innerHTML = '<option value="">error: ' + esc(e.message) + '</option>';
    }
  }
  $('#ns-project').onchange = loadWts;
  await loadWts();

  $('#ns-create').onclick = async () => {
    const pid = $('#ns-project').value;
    let cwd = $('#ns-wt').value;
    try {
      $('#ns-create').textContent = 'Spawning…';
      if (cwd === '__new__') {
        const name = $('#ns-newwt').value.trim();
        if (!name) { toast('Worktree name required', true); $('#ns-create').textContent = 'Spawn'; return; }
        const wt = await api('POST', `/api/projects/${pid}/worktrees`, { name });
        cwd = wt.path;
      }
      const sess = await api('POST', '/api/sessions', {
        projectId: pid, cwd,
        name: $('#ns-name').value.trim() || undefined,
        model: $('#ns-model').value.trim(),
        permissionMode: $('#ns-perm').value
      });
      closeModal();
      openChat(sess.id);
    } catch (e) {
      toast(e.message, true);
      $('#ns-create').textContent = 'Spawn';
    }
  };
}

// -- worktrees view --
async function renderWorktrees(v) {
  if (!S.projects.length) {
    v.innerHTML = `<h2 class="viewtitle">Worktrees</h2>
      <div class="empty"><div class="big">🌳</div>No projects registered.<br><br>
      <button class="btn primary" id="wt-addproj">Add a project</button></div>`;
    $('#wt-addproj').onclick = addProjectModal;
    return;
  }
  v.innerHTML = `<h2 class="viewtitle">Worktrees</h2>` + S.projects.map(p => `
    <div class="card" id="proj-${p.id}">
      <div class="row">
        <div class="grow"><h3>${esc(p.name)}</h3><div class="sub">${esc(shortPath(p.path))}</div></div>
        <button class="btn sm" data-newwt="${p.id}">＋ worktree</button>
      </div>
      <div class="mt" id="wtl-${p.id}"><div class="sub">Loading…</div></div>
    </div>`).join('');

  v.querySelectorAll('[data-newwt]').forEach(b => b.onclick = () => newWorktreeModal(b.dataset.newwt));

  for (const p of S.projects) {
    api('GET', `/api/projects/${p.id}/worktrees`).then(({ worktrees }) => {
      const el = $('#wtl-' + p.id);
      if (!el) return;
      el.innerHTML = worktrees.map(w => `
        <div class="wt-row">
          <div class="grow">
            <div class="row" style="gap:6px">
              <span class="branch">${esc(w.branch || (w.detached ? 'detached @ ' + w.head : '?'))}</span>
              ${w.isMain ? '<span class="badge main">main</span>' : ''}
              ${w.changes > 0 ? `<span class="badge dirty">${w.changes} changed</span>` : (w.changes === 0 ? '<span class="badge">clean</span>' : '')}
            </div>
            <div class="path">${esc(shortPath(w.path))}</div>
          </div>
          <button class="btn sm" data-git='${esc(JSON.stringify({ path: w.path }))}'>git</button>
          <button class="btn sm" data-sess='${esc(JSON.stringify({ projectId: p.id, cwd: w.path }))}'>▶</button>
          ${!w.isMain ? `<button class="btn sm danger" data-rmwt='${esc(JSON.stringify({ pid: p.id, path: w.path }))}'>✕</button>` : ''}
        </div>`).join('') || '<div class="sub">no worktrees</div>';

      el.querySelectorAll('[data-git]').forEach(b => b.onclick = () => gitModal(JSON.parse(b.dataset.git).path));
      el.querySelectorAll('[data-sess]').forEach(b => b.onclick = () => {
        const d = JSON.parse(b.dataset.sess);
        newSessionModal({ projectId: d.projectId, cwd: d.cwd });
      });
      el.querySelectorAll('[data-rmwt]').forEach(b => b.onclick = async () => {
        const d = JSON.parse(b.dataset.rmwt);
        if (!confirm('Remove worktree?\n' + d.path + '\n(The branch is kept.)')) return;
        try {
          await api('POST', `/api/projects/${d.pid}/worktrees/remove`, { path: d.path });
          toast('Worktree removed');
        } catch (e) {
          if (confirm('Failed: ' + e.message + '\n\nForce remove (discards uncommitted changes)?')) {
            await api('POST', `/api/projects/${d.pid}/worktrees/remove`, { path: d.path, force: true })
              .then(() => toast('Worktree force-removed'))
              .catch(err => toast(err.message, true));
          }
        }
        render();
      });
    }).catch(e => {
      const el = $('#wtl-' + p.id);
      if (el) el.innerHTML = `<div class="sub" style="color:var(--red)">${esc(e.message)}</div>`;
    });
  }
}

function newWorktreeModal(projectId) {
  openModal(`
    <h3>Spawn worktree</h3>
    <div class="field"><label>Name (folder under .claude/worktrees/, branch wt/&lt;name&gt;)</label>
      <input id="nw-name" placeholder="feature-x" autofocus></div>
    <div class="field"><label>Base ref (blank = current HEAD)</label><input id="nw-base" placeholder="main"></div>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn primary" id="nw-create">Create</button>
    </div>`);
  $('#nw-create').onclick = async () => {
    try {
      $('#nw-create').textContent = 'Creating…';
      await api('POST', `/api/projects/${projectId}/worktrees`, {
        name: $('#nw-name').value.trim(),
        base: $('#nw-base').value.trim() || undefined
      });
      closeModal(); toast('Worktree created'); render();
    } catch (e) { toast(e.message, true); $('#nw-create').textContent = 'Create'; }
  };
}

// -- git modal --
async function gitModal(dir) {
  openModal(`
    <h3>Git — <code style="font-size:13px">${esc(shortPath(dir))}</code></h3>
    <div id="git-status"><div class="sub">Loading status…</div></div>
    <div class="field mt"><label>Commit message</label><input id="git-msg" placeholder="what changed"></div>
    <div class="row" style="flex-wrap:wrap;gap:8px">
      <button class="btn" id="git-commit">Commit all</button>
      <button class="btn" id="git-push">Push</button>
      <button class="btn" id="git-pull">Pull</button>
      <button class="btn" id="git-diff">Diff</button>
      <button class="btn" id="git-log">Log</button>
    </div>
    <div id="git-out"></div>
    <div class="modal-actions"><button class="btn" onclick="closeModal()">Close</button></div>`);

  async function refreshStatus() {
    try {
      const { result } = await api('POST', '/api/git/status', { path: dir });
      $('#git-status').innerHTML = `
        <div class="row" style="flex-wrap:wrap;gap:6px">
          <span class="badge main">${esc(result.branch)}</span>
          ${result.ahead ? `<span class="badge">↑${result.ahead}</span>` : ''}
          ${result.behind ? `<span class="badge">↓${result.behind}</span>` : ''}
          <span class="badge ${result.total ? 'dirty' : ''}">${result.total} changed</span>
        </div>
        <div class="git-files mt">${result.files.map(f => `<div><span class="code">${esc(f.code)}</span>${esc(f.file)}</div>`).join('')}</div>`;
    } catch (e) {
      $('#git-status').innerHTML = `<div class="sub" style="color:var(--red)">${esc(e.message)}</div>`;
    }
  }
  refreshStatus();
  const out = (text) => $('#git-out').innerHTML = `<pre class="gitout">${esc(text)}</pre>`;
  const run = async (action, body) => {
    try {
      out('…');
      const { result } = await api('POST', '/api/git/' + action, { path: dir, ...body });
      out(typeof result === 'string' ? result : (result.stat ? result.stat + '\n' + result.diff : JSON.stringify(result, null, 2)));
      if (Array.isArray(result)) out(result.join('\n'));
      refreshStatus();
    } catch (e) { out('error: ' + e.message); }
  };
  $('#git-commit').onclick = () => run('commit', { message: $('#git-msg').value });
  $('#git-push').onclick = () => run('push');
  $('#git-pull').onclick = () => run('pull');
  $('#git-diff').onclick = () => run('diff');
  $('#git-log').onclick = () => run('log');
}

// -- previews view --
function renderPreviews(v) {
  const host = location.hostname;
  v.innerHTML = `
    <h2 class="viewtitle">Localhost previews</h2>
    <p class="sub" style="margin-bottom:14px">Widgets point at dev servers running on this machine (host: <code>${esc(host)}</code>). Start them with <code>--host</code> so they accept LAN connections when you're on your phone.</p>
    <div id="widget-grid">
    ${S.widgets.map(w => `
      <div class="card widget" id="w-${w.id}">
        <div class="row">
          <div class="grow"><h3>${esc(w.name)}</h3><div class="sub">:${w.port}${esc(w.path || '/')}</div></div>
          <button class="iconbtn" data-refresh="${w.id}" title="Refresh">⟳</button>
          <button class="iconbtn" data-expand="${w.id}" title="Expand">⤢</button>
          <a class="iconbtn" href="http://${esc(host)}:${w.port}${esc(w.path || '/')}" target="_blank" title="Open">↗</a>
          <button class="iconbtn" data-delw="${w.id}" title="Remove">✕</button>
        </div>
        <iframe src="http://${esc(host)}:${w.port}${esc(w.path || '/')}" loading="lazy"></iframe>
      </div>`).join('')}
    </div>
    ${!S.widgets.length ? '<div class="empty"><div class="big">🖥️</div>No preview widgets yet.</div>' : ''}
    <button class="fab" id="fab-widget">+</button>`;

  v.querySelectorAll('[data-refresh]').forEach(b => b.onclick = () => {
    const f = $('#w-' + b.dataset.refresh + ' iframe');
    f.src = f.src;
  });
  v.querySelectorAll('[data-expand]').forEach(b => b.onclick = () =>
    $('#w-' + b.dataset.expand).classList.toggle('expanded'));
  v.querySelectorAll('[data-delw]').forEach(b => b.onclick = async () => {
    await api('DELETE', '/api/widgets/' + b.dataset.delw);
    S.widgets = S.widgets.filter(w => w.id !== b.dataset.delw);
    render();
  });
  $('#fab-widget').onclick = () => {
    openModal(`
      <h3>Add preview widget</h3>
      <div class="field"><label>Name</label><input id="aw-name" placeholder="Vite dev server"></div>
      <div class="field"><label>Port</label><input id="aw-port" type="number" placeholder="5173"></div>
      <div class="field"><label>Path</label><input id="aw-path" value="/"></div>
      <div class="modal-actions">
        <button class="btn" onclick="closeModal()">Cancel</button>
        <button class="btn primary" id="aw-add">Add</button>
      </div>`);
    $('#aw-add').onclick = async () => {
      try {
        const w = await api('POST', '/api/widgets', {
          name: $('#aw-name').value.trim() || 'Preview',
          port: $('#aw-port').value, path: $('#aw-path').value.trim() || '/'
        });
        S.widgets.push(w); closeModal(); render();
      } catch (e) { toast(e.message, true); }
    };
  };
}

// -- settings view --
function renderSettings(v) {
  const ACCENTS = ['#e8795a', '#4fd1c5', '#818cf8', '#f472b6', '#4ade80', '#fbbf24', '#60a5fa'];
  v.innerHTML = `
    <h2 class="viewtitle">Settings</h2>

    <div class="section-label">Projects</div>
    <div class="card">
      ${S.projects.map(p => `
        <div class="wt-row">
          <div class="grow"><div class="branch">${esc(p.name)}</div><div class="path">${esc(p.path)}</div></div>
          <button class="btn sm danger" data-delp="${p.id}">Remove</button>
        </div>`).join('') || '<div class="sub">No projects yet</div>'}
      <button class="btn mt" id="set-addproj">＋ Add git project</button>
    </div>

    <div class="section-label">Personalization</div>
    <div class="card">
      <div class="field"><label>Instance name</label><input id="set-name" value="${esc(S.settings.instanceName || '')}"></div>
      <div class="field"><label>Accent</label>
        <div class="swatches">${ACCENTS.map(c =>
          `<button class="swatch ${S.settings.accent === c ? 'sel' : ''}" data-accent="${c}" style="background:${c}"></button>`).join('')}
        </div>
      </div>
    </div>

    <div class="section-label">Claude defaults</div>
    <div class="card">
      <div class="field"><label>Default model (blank = CLI default)</label><input id="set-model" value="${esc(S.settings.defaultModel || '')}" placeholder="claude-sonnet-5"></div>
      <div class="field"><label>Default permission mode</label>
        <select id="set-perm">
          <option value="acceptEdits">acceptEdits</option>
          <option value="plan">plan</option>
          <option value="default">default</option>
          <option value="bypassPermissions">bypassPermissions</option>
        </select>
      </div>
      <div class="field"><label>claude CLI path</label><input id="set-claude" value="${esc(S.settings.claudePath || 'claude')}"></div>
    </div>

    <div class="section-label">Private instance</div>
    <div class="card">
      <p class="sub" style="margin-bottom:10px">Set an access key to lock this instance to you — required for exposing it beyond your machine (private repos stay private). You can also drop <code>private/private.json</code> and <code>private/custom.css</code> next to the server for a personal, non-replicable overlay; both are gitignored.</p>
      <div class="field"><label>Access key ${window.__pwSet ? '(currently set)' : '(not set)'}</label>
        <input id="set-pw" type="password" placeholder="${window.__pwSet ? '••••••••  (type to change, blank keeps current)' : 'leave blank for open access'}"></div>
    </div>

    <button class="btn primary" id="set-save" style="width:100%;justify-content:center">Save settings</button>
    <p class="sub" style="margin-top:16px;text-align:center">claude-work-manager · open source core + private overlay</p>`;

  v.querySelectorAll('[data-delp]').forEach(b => b.onclick = async () => {
    if (!confirm('Remove project from the manager? (Repo itself is untouched.)')) return;
    await api('DELETE', '/api/projects/' + b.dataset.delp);
    S.projects = S.projects.filter(p => p.id !== b.dataset.delp);
    render();
  });
  $('#set-addproj').onclick = addProjectModal;
  $('#set-perm').value = S.settings.defaultPermissionMode || 'acceptEdits';
  let accent = S.settings.accent;
  v.querySelectorAll('[data-accent]').forEach(b => b.onclick = () => {
    accent = b.dataset.accent;
    v.querySelectorAll('.swatch').forEach(s => s.classList.toggle('sel', s === b));
    document.documentElement.style.setProperty('--accent', accent);
  });
  $('#set-save').onclick = async () => {
    const body = {
      instanceName: $('#set-name').value.trim() || 'Claude Work Manager',
      accent,
      defaultModel: $('#set-model').value.trim(),
      defaultPermissionMode: $('#set-perm').value,
      claudePath: $('#set-claude').value.trim() || 'claude'
    };
    const pw = $('#set-pw').value;
    if (pw) body.password = pw;
    try {
      await api('PUT', '/api/settings', body);
      Object.assign(S.settings, body);
      if (pw) { S.key = pw; localStorage.setItem('workmgr-key', pw); window.__pwSet = true; }
      toast('Saved');
      render();
    } catch (e) { toast(e.message, true); }
  };
}

function addProjectModal() {
  openModal(`
    <h3>Add git project</h3>
    <div class="field"><label>Absolute path to the repo on the server machine</label>
      <input id="ap-path" placeholder="C:\\dev\\my-app or /home/me/my-app"></div>
    <div class="field"><label>Display name (optional)</label><input id="ap-name"></div>
    <div class="modal-actions">
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn primary" id="ap-add">Add</button>
    </div>`);
  $('#ap-add').onclick = async () => {
    try {
      const p = await api('POST', '/api/projects', {
        path: $('#ap-path').value.trim(), name: $('#ap-name').value.trim() || undefined
      });
      S.projects.push(p); closeModal(); toast('Project added'); render();
    } catch (e) { toast(e.message, true); }
  };
}

// ---------- chat ----------
function currentSession() { return S.sessions.find(s => s.id === (S.activeSession && S.activeSession.id)); }

function updateChatStatus() {
  const s = currentSession();
  if (!s) return;
  S.activeSession = s;
  const pill = $('#chat-status');
  pill.className = 'pill ' + s.status;
  pill.querySelector('.lbl').textContent = s.status;
  $('#chat').classList.toggle('busy', s.status === 'running');
  const typing = $('#chat-typing');
  if (typing) typing.style.display = s.status === 'running' ? '' : 'none';
}

async function openChat(id) {
  const s = S.sessions.find(x => x.id === id);
  if (!s) return;
  S.activeSession = s;
  $('#chat').classList.remove('hidden');
  $('#chat-title').textContent = s.name;
  $('#chat-sub').innerHTML = `${esc(s.projectName || '')} · <code>${esc(s.branch || '')}</code> · ${esc(s.permissionMode)}`;
  const body = $('#chat-body');
  body.innerHTML = '<div class="sysline">Loading history…</div>';
  try {
    const { events } = await api('GET', `/api/sessions/${id}/history`);
    body.innerHTML = '';
    events.forEach(ev => appendChatEvent(ev, true));
    body.insertAdjacentHTML('beforeend', '<div class="typing" id="chat-typing" style="display:none"><span></span><span></span><span></span></div>');
    updateChatStatus();
    body.scrollTop = body.scrollHeight;
  } catch (e) {
    body.innerHTML = `<div class="sysline">${esc(e.message)}</div>`;
  }
}

function appendChatEvent(ev, noScroll) {
  const body = $('#chat-body');
  const typing = $('#chat-typing');
  const html = renderEvent(ev);
  if (!html) return;
  if (typing) typing.insertAdjacentHTML('beforebegin', html);
  else body.insertAdjacentHTML('beforeend', html);
  if (!noScroll) body.scrollTop = body.scrollHeight;
}

function renderEvent(ev) {
  switch (ev.type) {
    case 'user-input':
      return `<div class="msg user"><div class="bubble">${md(ev.text)}</div></div>`;
    case 'assistant': {
      if (!ev.message || !Array.isArray(ev.message.content)) return '';
      return ev.message.content.map(b => {
        if (b.type === 'text' && b.text) {
          return `<div class="msg assistant"><div class="bubble">${md(b.text)}</div></div>`;
        }
        if (b.type === 'tool_use') {
          let input = JSON.stringify(b.input || {}, null, 2);
          if (input.length > 1200) input = input.slice(0, 1200) + '\n…';
          return `<details class="tool-card"><summary>🔧 <span class="tname">${esc(b.name)}</span><span style="flex:1"></span>›</summary><pre>${esc(input)}</pre></details>`;
        }
        return '';
      }).join('');
    }
    case 'user': {
      if (!ev.message || !Array.isArray(ev.message.content)) return '';
      return ev.message.content.map(b => {
        if (b.type === 'tool_result') {
          let text = typeof b.content === 'string' ? b.content
            : (Array.isArray(b.content) ? b.content.map(c => c.text || '').join('\n') : '');
          if (!text.trim()) return '';
          if (text.length > 1500) text = text.slice(0, 1500) + '\n…';
          return `<details class="tool-card"><summary>${b.is_error ? '❌' : '📄'} tool result</summary><pre>${esc(text)}</pre></details>`;
        }
        return '';
      }).join('');
    }
    case 'system':
      if (ev.subtype === 'init') {
        return `<div class="sysline">— session started · ${esc(ev.model || '')} · ${esc((ev.cwd || '').split(/[\\/]/).pop())} —</div>`;
      }
      return '';
    case 'result': {
      const cost = ev.total_cost_usd || ev.cost_usd || 0;
      const secs = ev.duration_ms ? Math.round(ev.duration_ms / 1000) + 's' : '';
      if (ev.is_error) {
        return `<div class="result-chip err">✗ error ${esc(String(ev.result || ev.subtype || '').slice(0, 300))}</div>`;
      }
      return `<div class="result-chip">✓ done · ${secs}${cost ? ' · ' + fmtCost(cost) : ''}</div>`;
    }
    case 'stderr':
      return `<div class="stderr-line">${esc(ev.text.slice(0, 500))}</div>`;
    case 'proc-error':
      return `<div class="result-chip err">✗ ${esc(ev.text)}</div>`;
    case 'proc-exit':
      return `<div class="sysline">— claude process exited (${ev.code}) — next message resumes the session —</div>`;
    case 'aborted':
      return `<div class="result-chip err">■ stopped</div>`;
    default:
      return '';
  }
}

$('#chat-back').onclick = () => {
  $('#chat').classList.add('hidden');
  S.activeSession = null;
  render();
};
$('#chat-send').onclick = sendMessage;
$('#chat-stop').onclick = async () => {
  if (S.activeSession) await api('POST', `/api/sessions/${S.activeSession.id}/stop`).catch(() => {});
};
const chatInput = $('#chat-input');
chatInput.addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey && window.innerWidth > 900) {
    e.preventDefault(); sendMessage();
  }
});
chatInput.addEventListener('input', () => {
  chatInput.style.height = 'auto';
  chatInput.style.height = Math.min(chatInput.scrollHeight, 140) + 'px';
});

async function sendMessage() {
  const text = chatInput.value.trim();
  if (!text || !S.activeSession) return;
  chatInput.value = '';
  chatInput.style.height = 'auto';
  try {
    await api('POST', `/api/sessions/${S.activeSession.id}/message`, { text });
  } catch (e) { toast(e.message, true); }
}

// ---------- boot ----------
async function boot() {
  try {
    const st = await api('GET', '/api/state');
    S.settings = st.settings; S.projects = st.projects;
    S.widgets = st.widgets; S.sessions = st.sessions;
    window.__pwSet = st.passwordSet;
    connectWS();
    render();
  } catch (e) {
    if (e.message !== 'unauthorized') toast(e.message, true);
  }
}
window.closeModal = closeModal;
boot();
