# Architecture

How Claude Work Manager is put together, end to end. Everything is deliberately boring: one Node process, the `git` and `claude` CLIs you already have, JSON files on disk, and a static frontend.

## System schematic

```
        phone / laptop browser (LAN or Tailscale)
        ┌───────────────────────────────────────────┐
        │  public/  (vanilla JS, no build step)     │
        │  Sessions · Worktrees · Previews · Config │
        └────────────┬──────────────────┬───────────┘
            HTTP /api/*            WS /ws  (live events)
                     │                  │
        ┌────────────▼──────────────────▼───────────┐
        │  server.js  (Express + ws, port 7777)     │
        │  · auth gate (access key, all routes+WS)  │
        │  · REST: projects/worktrees/git/sessions  │
        │  · broadcast: session events + status     │
        └───┬───────────────┬───────────────┬───────┘
            │               │               │
   ┌────────▼──────┐ ┌──────▼───────┐ ┌─────▼─────────────┐
   │ lib/claude.js │ │  lib/git.js  │ │   lib/store.js    │
   │ ClaudeSession │ │ git CLI wrap │ │ data/ persistence │
   └───────┬───────┘ └──────┬───────┘ │ private/ overlay  │
           │                │         └───────────────────┘
     spawns per session     │
   ┌───────▼────────────────▼──────────────────────────────┐
   │  your machine                                         │
   │  claude CLI (your login)   git worktrees   dev servers│
   └───────────────────────────────────────────────────────┘
```

## The session engine

Each session is one `claude` CLI child process running in a chosen worktree:

```
claude -p --input-format stream-json --output-format stream-json --verbose
       [--permission-mode acceptEdits | plan | ...]
       [--dangerously-skip-permissions]        # bypassPermissions mode
       [--model claude-sonnet-5]
       [--resume <session_id>]                 # after a crash/restart
```

Message flow for one turn:

```
UI textarea ──POST /api/sessions/:id/message──▶ server
  server ──JSON line──▶ claude stdin      {"type":"user","message":{...}}
  claude stdout ──JSON lines──▶ server    system/init · assistant · user(tool_result) · result
  server ──▶ append data/sessions/<id>.jsonl   (durable history)
         ──▶ WS broadcast {type:"event", sessionId, event}   (live UI)
```

Key properties:

- **Multi-turn, one process.** The CLI stays alive between turns in streaming-input mode; later messages write to the same stdin. A `result` event closes each turn (with `total_cost_usd` and `duration_ms`, which the UI surfaces).
- **Crash-proof resume.** The `session_id` from the `init` event is persisted. If the process is gone when the next message arrives, it respawns with `--resume` and the conversation continues.
- **Concurrency is free.** Sessions are independent processes in independent worktrees. The manager imposes no limit; your CPU/RAM and rate limits do.
- **Your account, no keys.** The child process inherits the `claude` CLI's own login. The manager never sees or stores credentials.
- **Stop is a real kill.** On Windows `taskkill /T /F` on the process tree; elsewhere SIGTERM.

## The worktree model

One agent, one worktree, one branch — so concurrent agents can never trample each other's working tree:

```
my-repo/
├── .git/info/exclude        ← ".claude/worktrees/" auto-added
├── src/ …                   ← main worktree (your own editing)
└── .claude/worktrees/
    ├── feature-login/       ← branch wt/feature-login   (agent A)
    └── bugfix-nav/          ← branch wt/bugfix-nav      (agent B)
```

Spawning a worktree runs `git worktree add -b wt/<name> <repo>/.claude/worktrees/<name> [base]`. Removing one keeps its branch — the work survives; merge or delete it with normal git. The `.claude/worktrees/` location matches Claude Code's own worktree-isolation convention, so agents launched by other tooling show up here too.

## Persistence layout

```
data/                        (gitignored — the personal state layer)
├── config.json              settings · registered projects · preview widgets
├── sessions.json            session metadata (cwd, model, cost, resume id…)
└── sessions/<id>.jsonl      full event history per session, append-only

private/                     (gitignored — the personal identity layer)
├── private.json             merged over settings at read time (name, accent…)
└── custom.css               served at /custom.css, loaded after style.css
```

This split is the open-source boundary: the repo ships only code and `private.example/`. Everything that makes an instance *yours* — private repo paths, chat history, branding, access key — lives in the two gitignored directories and cannot leak into a fork or PR.

## Security model

- If an access key is set (`WORKMGR_PASSWORD` env beats `settings.password`), every `/api/*` request needs the `x-workmgr-key` header and the WebSocket upgrade needs `?key=`. Wrong key: 401 / socket destroyed. The static shell is public; all data and actions are not.
- The threat to take seriously: a session executes code as you. Treat the manager like SSH — bind it to localhost or a private overlay network (Tailscale), never the open internet.
- `bypassPermissions` mode is per-session and opt-in; the default (`acceptEdits`) auto-approves only file edits inside the worktree.

## Preview widgets

A widget is `{name, port, path}`. The iframe URL is built **in the browser** as `http://<location.hostname>:<port><path>` — so the same widget resolves to `localhost` on your desk and to your machine's LAN/Tailscale IP on your phone. Start dev servers with `--host` so they accept non-localhost connections.
