<p align="center"><img src="docs/assets/hero.svg" alt="claude-work-manager — run a fleet of Claude Code agents from your phone" width="100%"></p>

<p align="center">
  <b>A self-hosted dashboard that runs concurrent Claude Code agents — one per git worktree — and hands you the whole fleet on your phone.</b>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/node-%E2%89%A518-339933?style=flat-square&logo=node.js&logoColor=white" alt="Node 18+">
  <img src="https://img.shields.io/badge/deps-express%20%2B%20ws-f97316?style=flat-square" alt="Dependencies: express + ws">
  <img src="https://img.shields.io/badge/frontend-no%20build%20step-f59e0b?style=flat-square" alt="No build step">
  <img src="https://img.shields.io/github/license/ChinmayGit8765/claude-work-manager?style=flat-square&color=f97316" alt="MIT license">
  <img src="https://img.shields.io/github/stars/ChinmayGit8765/claude-work-manager?style=flat-square&color=eab308" alt="Stars">
</p>

It drives the **`claude` CLI that is already logged in on your machine** — your account, your subscription, **no API keys stored anywhere**. Spawn an isolated worktree, brief an agent in it, watch the tool calls stream in, refresh a localhost preview of your dev server, then commit and push. From the couch.

## ✨ What it does

- **Sessions** — each one is a real `claude -p --input-format stream-json --output-format stream-json` child process in a directory you choose. Chat UI with tool-use cards, cost and duration per turn, a stop button, and automatic `--resume` if the process died between turns. Run as many at once as your machine and rate limits allow; the manager imposes no cap.
- **Worktrees** — every worktree of every registered repo in one list, with branch, `main` badge and dirty-file count. Spawn new ones (created at `<repo>/.claude/worktrees/<name>` on branch `wt/<name>`, matching the Claude Code convention and auto-added to `.git/info/exclude`) and remove them when the lane is done. One agent per worktree means agents never trample each other.
- **Git from the phone** — per-worktree `status`, `log`, `diff`, commit-all, push, pull.
- **Localhost previews** — widgets that iframe your dev servers. The URL is assembled *in the browser* as `http://<location.hostname>:<port><path>`, so the same widget resolves to `localhost` at your desk and to your LAN/Tailscale IP on your phone (start dev servers with `--host`).
- **Locked to you** — one access key gates every `/api/*` call, every page of chat history and the WebSocket upgrade.
- **Yours-looking** — instance name, accent colour, default model and default permission mode, persisted server-side; plus a gitignored `private/` overlay for real branding.

## 🎬 See it

<p align="center">
  <img src="docs/assets/tour.gif" width="330" alt="Phone tour: Sessions, Previews, Settings, back to Sessions, then the New session sheet">
  <br><sub><b>The whole tool on a phone</b> — four tabs, then the sheet that spawns an agent into a worktree.</sub>
</p>

<table><tr>
<td width="50%"><img src="docs/assets/mobile-sessions.png" alt="Sessions tab on a phone: three sessions across two repos with status pills"><br><sub>Sessions — three lanes across two repos. All stopped in this capture (no agent attached); a live one shows a <code>running</code> pill, the last assistant line and the turn cost.</sub></td>
<td width="50%"><img src="docs/assets/mobile-worktrees.png" alt="Worktrees tab on a phone: two repos, main plus wt/ worktrees, each with git and spawn buttons"><br><sub>Worktrees — registered repos, their <code>main</code> checkout and every <code>wt/…</code> worktree, each with a clean/dirty badge, a git panel and a spawn button.</sub></td>
</tr><tr>
<td width="50%"><img src="docs/assets/desktop-worktrees.png" alt="The same worktrees view at 1280px with a left sidebar"><br><sub>Same instance on a laptop — the bottom tab bar becomes a sidebar. One codebase, no separate desktop app.</sub></td>
<td width="50%"><img src="docs/assets/desktop-previews.png" alt="Previews tab showing two widgets iframing localhost:5173 and localhost:8787/health"><br><sub>Previews — two widgets iframing live dev servers on <code>:5173</code> and <code>:8787/health</code>, with refresh, expand and open-in-tab.</sub></td>
</tr></table>

## 🧠 How it works

One Node process, the `git` and `claude` CLIs you already have, JSON files on disk, and a static frontend with no build step.

```mermaid
flowchart LR
  P["📱 browser<br/>public/ vanilla JS"]
  S["server.js<br/>Express + ws · :7777<br/>access-key gate"]
  C["lib/claude.js<br/>ClaudeSession"]
  G["lib/git.js<br/>git CLI wrapper"]
  T["lib/store.js<br/>data/ + private/"]
  K["claude CLI<br/>stream-json, your login"]
  W["git worktree<br/>.claude/worktrees/NAME"]
  D["your dev servers<br/>:5173, :8787 …"]
  P -->|"HTTP /api/*"| S
  P <-->|"WS /ws · live events"| S
  S --> C
  S --> G
  S --> T
  C -->|"spawn 1 per session"| K
  K --> W
  G --> W
  P -.->|"iframe, browser-side URL"| D
```

Spawning an agent into a fresh lane, end to end:

```mermaid
sequenceDiagram
  participant U as 📱 You
  participant S as server.js
  participant G as git
  participant K as claude CLI
  U->>S: POST /api/projects/:id/worktrees (name)
  S->>G: worktree add .claude/worktrees/NAME -b wt/NAME
  G-->>S: path + branch (path added to .git/info/exclude)
  U->>S: POST /api/sessions (cwd = that worktree)
  U->>S: POST /api/sessions/:id/message (your briefing)
  S->>K: spawn claude -p --input-format stream-json in cwd
  K-->>S: init · assistant · tool_result · result (cost, duration)
  S-->>U: WS broadcast + append data/sessions/ID.jsonl
```

The CLI stays alive between turns in streaming-input mode, so a session is one process and one conversation. The `session_id` from the `init` event is persisted; if the process is gone when your next message arrives, the server respawns it with `--resume` and the thread continues. Every event is appended to `data/sessions/<id>.jsonl`, so history survives a server restart and loads back into the chat view.

Full write-up: **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**.

## 🚀 Quick start

```bash
git clone https://github.com/ChinmayGit8765/claude-work-manager
cd claude-work-manager
npm install
npm start
```

Open `http://localhost:7777`. The console also prints your LAN address for phone access.

**Requirements:** Node 18+, `git`, and the [Claude Code CLI](https://claude.com/claude-code) installed and logged in (`claude` on `PATH`, or set a custom path in Settings).

Then: **Settings → Add git project** (absolute path to a repo on this machine) → **Sessions → +** → pick a worktree or spawn a new one → talk to Claude.

### Lock it down before it leaves localhost

Sessions read your private repos and run tools as you, so set an **access key** before exposing the instance beyond localhost:

```bash
WORKMGR_PASSWORD=your-secret npm start     # or set it in Settings
```

Every API call, page of chat history and WebSocket upgrade then requires the key (the UI asks once and remembers it).

**For real on-the-go access use [Tailscale](https://tailscale.com)** (or any VPN/tunnel) rather than port-forwarding — the instance can execute code on your machine, so it should never be reachable from the open internet, password or not.

## 🗂️ Project layout

```
server.js              Express + ws: auth gate, REST, event broadcast
lib/
  claude.js            ClaudeSession — spawns/feeds/kills one claude CLI process
  git.js               git + worktree helpers (create, list, status, commit, push)
  store.js             JSON persistence + the private/ overlay reader
public/
  index.html           app shell (login, tabs, chat, modals)
  app.js               the whole frontend — views, WS client, chat renderer
  style.css            dark theme, accent driven by a CSS variable
docs/                  ARCHITECTURE · AGENTIC-SETUP · AGENT-CREATION
private.example/       template for your gitignored private/ overlay
data/                  (gitignored, created at runtime) config, sessions, history
```

## 🧰 Stack

| Layer | Choice | Why |
|---|---|---|
| HTTP + static | Express 4 | one dependency serves the API and the app shell from one process |
| Live updates | `ws` WebSocket | server pushes session events and status; the UI never polls |
| Agent runtime | `claude` CLI child process, stream-json | uses the login you already have — no API key in this repo, ever |
| Isolation | git worktrees under `.claude/worktrees/` | concurrent agents with zero interference; matches the Claude Code convention |
| Frontend | vanilla JS + CSS, no build step | edit `public/app.js`, reload the phone; nothing to compile or deploy |
| Persistence | JSON + append-only JSONL under `data/` | greppable, diffable, no database to run |
| Auth | one access key (`x-workmgr-key` header, `?key=` on WS) | single-owner tool: one secret, all routes |
| Personalization | gitignored `private/` overlay | your branding and defaults track upstream with a plain `git pull` |

## 🔐 Permission modes

Per session you choose how much autonomy the agent gets. The mode is decided **at spawn time** — headless sessions have no approval prompt to answer, so pick deliberately.

| Mode | The agent can | Use it for |
|---|---|---|
| `acceptEdits` *(default)* | edit files freely; other tools per policy | normal feature and bugfix lanes |
| `plan` | read only | reviews, audits, planning, questions about the code |
| `default` | nothing unapproved — headless means most tools are denied | strictest; rarely useful here |
| `bypassPermissions` | everything, no prompts | fast and dangerous — throwaway worktrees only |

## ⚙️ Configuration

| Env var | Default | |
|---|---|---|
| `PORT` | `7777` | HTTP port |
| `WORKMGR_PASSWORD` | – | Access key (overrides the one saved in Settings) |

Everything else lives in `data/config.json` and is editable from the Settings tab.

<details>
<summary><b>Open-source core vs. your personal instance</b></summary>

<br>

The repo is the **open-source core**. Your **personal instance** is the core plus two gitignored layers that never leave your machine:

| Layer | What lives there |
|---|---|
| `data/` | Registered projects (including private repos), session metadata, chat history, widgets, settings |
| `private/` | Personal overlay: `private.json` (merged over settings — instance name, accent, …) and `custom.css` (your branding, served at `/custom.css`) |

Copy `private.example/` to `private/` to start your overlay. Nothing personal is committable, so publishing the repo cannot replicate — or leak — your setup.

</details>

<details>
<summary><b>Deeper guides</b></summary>

<br>

- **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** — full system schematics: session engine, worktree model, persistence layout, security model, preview widgets.
- **[docs/AGENTIC-SETUP.md](docs/AGENTIC-SETUP.md)** — patterns for running a personal fleet: lanes, builder + reviewer pairs, hotfix lanes, experiment sandboxes, the permission-mode matrix, the on-the-go workflow.
- **[docs/AGENT-CREATION.md](docs/AGENT-CREATION.md)** — how to create good agents: spawn settings, briefings, `CLAUDE.md`, reusable `.claude/agents/` roles, recipes, cost awareness.

</details>

## 🗺️ Status

Version `0.1.0` — a working personal tool, not a product.

- ✅ Sessions, worktrees, git actions, preview widgets, access key, personal overlay — all implemented and in daily use
- ✅ Windows and POSIX hosts (shell spawn plus `taskkill` process-tree cleanup on Windows)
- 🚧 No test suite and no CI in this repo yet
- 🔜 No approval UI: the permission mode is chosen when the session is spawned, and headless denials cannot be answered from the phone
- 🔜 Single-owner by design — one access key, no accounts or multi-user separation

## 📄 License

MIT — the core is yours to fork. Your `data/` and `private/` are yours alone.

<p align="center"><sub>Built by <a href="https://github.com/ChinmayGit8765">Chinmay</a> · part of the <a href="https://chinmaygit8765.github.io/exaryn-studio/">Exaryn</a> studio</sub></p>
