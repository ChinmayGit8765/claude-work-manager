// Wraps a Claude Code CLI process in streaming JSON mode. Each session runs
// `claude -p --input-format stream-json --output-format stream-json` in its
// worktree directory, using whatever account the `claude` CLI is logged into.
// Multi-turn: user messages are written to stdin as JSON lines; if the process
// died, the next message respawns it with --resume <session_id>.
const { spawn } = require('child_process');
const EventEmitter = require('events');

class ClaudeSession extends EventEmitter {
  constructor(opts) {
    super();
    this.id = opts.id;
    this.cwd = opts.cwd;
    this.model = opts.model || '';
    this.permissionMode = opts.permissionMode || 'acceptEdits';
    this.claudePath = opts.claudePath || 'claude';
    this.claudeSessionId = opts.claudeSessionId || null;
    this.proc = null;
    this.pending = 0;
    this.buf = '';
  }

  get status() {
    if (this.pending > 0) return 'running';
    return this.proc ? 'idle' : 'stopped';
  }

  buildArgs() {
    const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose'];
    if (this.permissionMode === 'bypassPermissions') {
      args.push('--dangerously-skip-permissions');
    } else if (this.permissionMode && this.permissionMode !== 'default') {
      args.push('--permission-mode', this.permissionMode);
    }
    if (this.model) args.push('--model', this.model);
    if (this.claudeSessionId) args.push('--resume', this.claudeSessionId);
    return args;
  }

  start() {
    if (this.proc) return;
    const args = this.buildArgs();
    this.proc = spawn(this.claudePath, args, {
      cwd: this.cwd,
      shell: process.platform === 'win32',
      windowsHide: true,
      env: { ...process.env, FORCE_COLOR: '0' }
    });
    this.buf = '';

    this.proc.stdout.on('data', (chunk) => {
      this.buf += chunk.toString();
      let idx;
      while ((idx = this.buf.indexOf('\n')) >= 0) {
        const line = this.buf.slice(0, idx).trim();
        this.buf = this.buf.slice(idx + 1);
        if (!line) continue;
        let obj;
        try { obj = JSON.parse(line); } catch (e) { continue; }
        this.handleEvent(obj);
      }
    });

    this.proc.stderr.on('data', (chunk) => {
      const text = chunk.toString().trim();
      if (text) this.emit('event', { type: 'stderr', text, ts: Date.now() });
    });

    this.proc.on('error', (err) => {
      this.emit('event', { type: 'proc-error', text: 'Failed to launch claude CLI: ' + err.message, ts: Date.now() });
      this.proc = null;
      this.pending = 0;
      this.emit('status');
    });

    this.proc.on('close', (code) => {
      this.proc = null;
      if (this.pending > 0) {
        this.emit('event', { type: 'proc-exit', code, ts: Date.now() });
      }
      this.pending = 0;
      this.emit('status');
    });
  }

  handleEvent(obj) {
    obj.ts = Date.now();
    if (obj.type === 'system' && obj.subtype === 'init' && obj.session_id) {
      this.claudeSessionId = obj.session_id;
    }
    if (obj.type === 'result') {
      this.pending = Math.max(0, this.pending - 1);
    }
    this.emit('event', obj);
    this.emit('status');
  }

  send(text) {
    if (!this.proc) this.start();
    const msg = { type: 'user', message: { role: 'user', content: [{ type: 'text', text }] } };
    this.proc.stdin.write(JSON.stringify(msg) + '\n');
    this.pending += 1;
    this.emit('event', { type: 'user-input', text, ts: Date.now() });
    this.emit('status');
  }

  stop() {
    if (!this.proc) return;
    const pid = this.proc.pid;
    if (process.platform === 'win32') {
      spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true });
    } else {
      try { this.proc.kill('SIGTERM'); } catch (e) { /* ok */ }
    }
    this.proc = null;
    if (this.pending > 0) {
      this.emit('event', { type: 'aborted', ts: Date.now() });
    }
    this.pending = 0;
    this.emit('status');
  }
}

module.exports = { ClaudeSession };
