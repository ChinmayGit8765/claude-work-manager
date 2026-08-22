// Git + worktree helpers. Worktrees are created under <repo>/.claude/worktrees/<name>
// to match the Claude Code convention, and that path is added to .git/info/exclude.
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

function git(cwd, args) {
  return new Promise((resolve, reject) => {
    execFile('git', args, { cwd, maxBuffer: 10 * 1024 * 1024, windowsHide: true }, (err, stdout, stderr) => {
      if (err) reject(new Error((stderr || err.message).trim()));
      else resolve(stdout);
    });
  });
}

async function isGitRepo(dir) {
  try {
    const out = await git(dir, ['rev-parse', '--is-inside-work-tree']);
    return out.trim() === 'true';
  } catch (e) {
    return false;
  }
}

// Resolve any path inside a repo to that repo's top level. Registering a
// subdirectory would otherwise leave the real main worktree unrecognised
// (no "main" badge, and offered a remove button it must never have).
async function repoRoot(dir) {
  const out = await git(dir, ['rev-parse', '--show-toplevel']);
  return path.resolve(out.trim());
}

async function currentBranch(dir) {
  try {
    return (await git(dir, ['rev-parse', '--abbrev-ref', 'HEAD'])).trim();
  } catch (e) {
    return '';
  }
}

async function listWorktrees(repoPath) {
  const out = await git(repoPath, ['worktree', 'list', '--porcelain']);
  const worktrees = [];
  let cur = null;
  for (const line of out.split('\n')) {
    if (line.startsWith('worktree ')) {
      if (cur) worktrees.push(cur);
      cur = { path: line.slice(9).trim(), branch: '', head: '', detached: false, bare: false };
    } else if (!cur) {
      continue;
    } else if (line.startsWith('HEAD ')) {
      cur.head = line.slice(5, 12);
    } else if (line.startsWith('branch ')) {
      cur.branch = line.slice(7).replace('refs/heads/', '').trim();
    } else if (line.trim() === 'detached') {
      cur.detached = true;
    } else if (line.trim() === 'bare') {
      cur.bare = true;
    }
  }
  if (cur) worktrees.push(cur);

  const main = path.resolve(repoPath);
  for (const wt of worktrees) {
    wt.isMain = path.resolve(wt.path) === main;
    try {
      const st = await git(wt.path, ['status', '--porcelain']);
      wt.changes = st.split('\n').filter(Boolean).length;
    } catch (e) {
      wt.changes = -1;
    }
  }
  return worktrees;
}

async function ensureExclude(repoPath) {
  try {
    let common = (await git(repoPath, ['rev-parse', '--git-common-dir'])).trim();
    if (!path.isAbsolute(common)) common = path.join(repoPath, common);
    const infoDir = path.join(common, 'info');
    fs.mkdirSync(infoDir, { recursive: true });
    const excludeFile = path.join(infoDir, 'exclude');
    let content = '';
    try { content = fs.readFileSync(excludeFile, 'utf8'); } catch (e) { /* new */ }
    if (!content.includes('.claude/worktrees/')) {
      fs.writeFileSync(excludeFile, content + (content.endsWith('\n') || !content ? '' : '\n') + '.claude/worktrees/\n');
    }
  } catch (e) { /* best effort */ }
}

async function branchExists(repoPath, branch) {
  try {
    await git(repoPath, ['rev-parse', '--verify', '--quiet', 'refs/heads/' + branch]);
    return true;
  } catch (e) {
    return false;
  }
}

async function createWorktree(repoPath, name, opts = {}) {
  if (!/^[A-Za-z0-9._-]+$/.test(name)) throw new Error('Worktree name may only use letters, numbers, dot, dash, underscore');
  const wtPath = path.join(repoPath, '.claude', 'worktrees', name);
  if (fs.existsSync(wtPath)) throw new Error('A worktree named "' + name + '" already exists');
  await ensureExclude(repoPath);
  const branch = opts.branch || 'wt/' + name;
  if (await branchExists(repoPath, branch)) {
    await git(repoPath, ['worktree', 'add', wtPath, branch]);
  } else {
    const args = ['worktree', 'add', '-b', branch, wtPath];
    if (opts.base) args.push(opts.base);
    await git(repoPath, args);
  }
  return { path: wtPath, branch };
}

async function removeWorktree(repoPath, wtPath, force = false) {
  const args = ['worktree', 'remove'];
  if (force) args.push('--force');
  args.push(wtPath);
  // A session process killed moments ago can still hold the worktree dir on
  // Windows — retry once after a short delay before giving up.
  try {
    await git(repoPath, args);
  } catch (e) {
    await new Promise(r => setTimeout(r, 1200));
    await git(repoPath, args);
  }
  await git(repoPath, ['worktree', 'prune']).catch(() => {});
}

async function status(dir) {
  const out = await git(dir, ['status', '--porcelain=v1', '-b']);
  const lines = out.split('\n').filter(Boolean);
  let branch = '', ahead = 0, behind = 0;
  const files = [];
  for (const line of lines) {
    if (line.startsWith('## ')) {
      const m = line.slice(3).match(/^([^.\s]+(?:[^\s.]|\.(?!\.))*)/);
      branch = m ? m[1] : line.slice(3);
      const a = line.match(/ahead (\d+)/); if (a) ahead = +a[1];
      const b = line.match(/behind (\d+)/); if (b) behind = +b[1];
    } else {
      files.push({ code: line.slice(0, 2), file: line.slice(3) });
    }
  }
  return { branch, ahead, behind, files: files.slice(0, 200), total: files.length };
}

async function log(dir, n = 20) {
  const out = await git(dir, ['log', '--oneline', '--decorate=short', '-n', String(n)]);
  return out.split('\n').filter(Boolean);
}

async function diff(dir) {
  const stat = await git(dir, ['diff', 'HEAD', '--stat']).catch(() => '');
  let full = await git(dir, ['diff', 'HEAD']).catch(() => '');
  const lines = full.split('\n');
  const truncated = lines.length > 500;
  if (truncated) full = lines.slice(0, 500).join('\n');
  return { stat, diff: full, truncated };
}

async function commitAll(dir, message) {
  if (!message || !message.trim()) throw new Error('Commit message required');
  await git(dir, ['add', '-A']);
  const out = await git(dir, ['commit', '-m', message]);
  return out.trim();
}

async function push(dir) {
  const out = await git(dir, ['push', '-u', 'origin', 'HEAD']);
  return out.trim() || 'Pushed';
}

async function pull(dir) {
  const out = await git(dir, ['pull', '--ff-only']);
  return out.trim();
}

async function branches(repoPath) {
  const out = await git(repoPath, ['branch', '--format=%(refname:short)']);
  return out.split('\n').filter(Boolean);
}

module.exports = {
  isGitRepo, repoRoot, currentBranch, listWorktrees, createWorktree, removeWorktree,
  status, log, diff, commitAll, push, pull, branches
};
