// Simple JSON persistence for settings, projects, widgets and session metadata.
// Everything lives under data/ (gitignored) so a deployment's personal state
// never becomes part of the open-source repo.
const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data');
const SESS_DIR = path.join(DATA_DIR, 'sessions');
const CONFIG_FILE = path.join(DATA_DIR, 'config.json');
const PRIVATE_DIR = path.join(__dirname, '..', 'private');

const DEFAULTS = {
  settings: {
    accent: '#e8795a',
    defaultModel: '',
    defaultPermissionMode: 'acceptEdits',
    claudePath: 'claude',
    password: '',
    instanceName: 'Claude Work Manager'
  },
  projects: [],
  widgets: []
};

function ensureDirs() {
  fs.mkdirSync(SESS_DIR, { recursive: true });
}

// Tolerate a UTF-8 BOM — hand-edited configs on Windows often have one.
function readJson(file) {
  const raw = fs.readFileSync(file, 'utf8');
  return JSON.parse(raw.charCodeAt(0) === 0xFEFF ? raw.slice(1) : raw);
}

function load() {
  ensureDirs();
  let cfg = {};
  try {
    cfg = readJson(CONFIG_FILE);
  } catch (e) { /* first run */ }
  return {
    settings: { ...DEFAULTS.settings, ...(cfg.settings || {}) },
    projects: cfg.projects || [],
    widgets: cfg.widgets || []
  };
}

let state = load();

function save() {
  ensureDirs();
  fs.writeFileSync(CONFIG_FILE, JSON.stringify({
    settings: state.settings,
    projects: state.projects,
    widgets: state.widgets
  }, null, 2));
}

// ---- session metadata ----
const META_FILE = path.join(DATA_DIR, 'sessions.json');
let sessions = [];
try { sessions = readJson(META_FILE); } catch (e) { /* first run */ }

function saveSessions() {
  ensureDirs();
  fs.writeFileSync(META_FILE, JSON.stringify(sessions, null, 2));
}

function historyFile(id) {
  return path.join(SESS_DIR, id + '.jsonl');
}

function appendEvent(id, event) {
  ensureDirs();
  fs.appendFileSync(historyFile(id), JSON.stringify(event) + '\n');
}

function readHistory(id, limit = 1000) {
  try {
    const lines = fs.readFileSync(historyFile(id), 'utf8').split('\n').filter(Boolean);
    return lines.slice(-limit).map(l => {
      try { return JSON.parse(l); } catch (e) { return null; }
    }).filter(Boolean);
  } catch (e) {
    return [];
  }
}

function deleteHistory(id) {
  try { fs.unlinkSync(historyFile(id)); } catch (e) { /* ok */ }
}

// Personal overlay: a gitignored private/ dir may add branding/config on top
// of the open-source defaults (private.json merged into settings, custom.css
// served to the UI). This is what makes a personal instance personal.
function privateOverlay() {
  const out = { settings: null, css: null };
  try {
    out.settings = readJson(path.join(PRIVATE_DIR, 'private.json'));
  } catch (e) { /* none */ }
  try {
    out.css = fs.readFileSync(path.join(PRIVATE_DIR, 'custom.css'), 'utf8');
  } catch (e) { /* none */ }
  return out;
}

module.exports = {
  state, save, sessions, saveSessions,
  appendEvent, readHistory, deleteHistory,
  privateOverlay, DATA_DIR
};
