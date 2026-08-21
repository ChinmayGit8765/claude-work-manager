# Claude Work Manager

A self-hosted, mobile-first dashboard for running **concurrent Claude Code sessions across git worktrees** — spawn isolated worktrees, chat with a Claude Code agent in each one, watch localhost previews of your dev servers, and commit/push from your phone.

It runs Claude through the **`claude` CLI that's already logged in on your machine** — your account, your subscription, no API keys stored anywhere.

```
┌──────────────────────────────────────────────────┐
│  Sessions   Worktrees   Previews   Settings      │
│                                                  │
│  ⚡ feature-login   [running]  wt/feature-login  │
│  ⚡ bugfix-nav      [idle]     wt/bugfix-nav     │
│                                                  │
│  🖥️ localhost:5173 preview widget                │
└──────────────────────────────────────────────────┘
```

## What it does

- **Sessions** — spawn Claude Code agents (`claude -p --output-format stream-json`) in any repo or worktree. Chat UI with tool-use cards, cost + duration per turn, stop button, resumes automatically if the process dies (via `--resume`). Run as many concurrently as your machine can handle.
- **Worktrees** — view every worktree of your registered repos, spawn new ones (created under `<repo>/.claude/worktrees/<name>` on branch `wt/<name>`, matching the Claude Code convention and auto-added to `.git/info/exclude`), and remove them when done. Each session gets its own worktree so agents never trample each other.
- **Git** — per-worktree status, log, diff, commit-all, push, pull. Ship from the couch.
- **Previews** — widgets that iframe your dev servers (`localhost:5173` etc.). URLs are built from the browser's hostname, so they work from your phone on the same network too (start dev servers with `--host`).
- **Personalized** — instance name, accent color, default model + permission mode, all persisted server-side.

## Quick start

```bash
git clone <this repo>
cd claude-work-manager
npm install
npm start
```

Open `http://localhost:7777`. The console also prints your LAN address for phone access.

Requirements: Node 18+, git, and the [Claude Code CLI](https://claude.com/claude-code) installed and logged in (`claude` on PATH, or set a custom path in Settings).

Then: **Settings → Add git project** (absolute path to a repo on this machine) → **Sessions → +** → pick a worktree or spawn a new one → talk to Claude.

## Docs

- **[ARCHITECTURE.md](docs/ARCHITECTURE.md)** — full system schematics: session engine, worktree model, persistence, security.
- **[AGENTIC-SETUP.md](docs/AGENTIC-SETUP.md)** — patterns for running a personal fleet of agents: lanes, builder+reviewer pairs, hotfix lanes, sandboxes, on-the-go workflow.
- **[AGENT-CREATION.md](docs/AGENT-CREATION.md)** — how to create good agents: spawn settings, briefings, `CLAUDE.md`, reusable `.claude/agents/` roles, recipes.

## Open-source core vs. personal instance

The repo is the **open-source core**. Your **personal instance** is the core plus two gitignored layers that never leave your machine:

| Layer | What lives there |
|---|---|
| `data/` | Your registered projects (including private repos), sessions, chat history, widgets, settings |
| `private/` | Personal overlay: `private.json` (merged over settings — instance name, accent, …) and `custom.css` (your branding) |

Copy `private.example/` to `private/` to start your overlay. Nothing personal is ever committable, so publishing the repo can't replicate your setup.

### Locking it down (private repos)

Set an **access key** so only you can reach the instance — required before exposing it beyond localhost, since sessions can read your private repos and run tools:

```bash
WORKMGR_PASSWORD=your-secret npm start     # or set it in Settings
```

Every API call, page of chat history, and websocket then requires the key (the UI asks once and remembers it).

**For real on-the-go access, use [Tailscale](https://tailscale.com)** (or any VPN/tunnel) rather than port-forwarding — the instance can execute code on your machine, so it should never be reachable from the open internet, password or not.

## Permission modes

Per session you choose how much autonomy the agent gets:

- `acceptEdits` *(default)* — auto-accepts file edits, asks nothing else works headless
- `plan` — read-only planning mode
- `default` — anything unapproved is denied (strictest; some tools will fail headless)
- `bypassPermissions` — skips all prompts. Fast, dangerous. Best inside a throwaway worktree.

## Configuration

| Env var | Default | |
|---|---|---|
| `PORT` | `7777` | HTTP port |
| `WORKMGR_PASSWORD` | – | Access key (overrides the one in Settings) |

Everything else lives in `data/config.json` and is editable from the Settings tab.

## License

MIT — the core is yours to fork. Your `data/` and `private/` are yours alone.
