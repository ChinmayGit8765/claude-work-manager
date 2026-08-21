# Personal Agentic Setup — Schematics

Recipes for organizing a fleet of Claude Code agents around your repos with this manager. The unit of everything is the **lane**: one worktree + one session + one intent.

```
                 you (phone or desk)
                        │  short messages, reviews, merges
        ┌───────────────┼──────────────────┐
        ▼               ▼                  ▼
   lane: feature    lane: bugfix      lane: experiment
   wt/feature-x     wt/fix-nav        wt/spike-idea
   acceptEdits      acceptEdits       bypassPermissions
        │               │                  │
        └── commit ──── commit ──────── (throwaway)
                 ▼
          push → PR → merge → remove worktree
```

## Base schematic: the solo feature factory

The default shape for one person shipping features concurrently.

1. Register your repo (Settings → Projects).
2. For each piece of work, **Sessions → + → spawn new worktree** named after the task (`feature-login`, `fix-nav`). One intent per lane — agents with a single job finish and stay reviewable.
3. Brief the agent in one message like a good ticket: goal, constraints, definition of done ("run the tests before you claim it works").
4. While agent A builds, open lane B and brief the next task. Check back on the Sessions list — status pills show who's running, idle cards are ready for review.
5. Review with the **git** button on the lane's worktree: status → diff → commit → push. Then PR and merge with your normal flow, and remove the worktree (✕). The branch survives until you delete it.

Steady state: 2–4 active lanes is comfortable to supervise; beyond that your review attention, not the machine, is the bottleneck.

## Schematic: builder + reviewer pair

Use a second, read-only agent as a fresh pair of eyes on the first agent's diff.

```
lane 1: wt/feature-x   acceptEdits   "build the feature"
lane 2: wt/feature-x   plan          "review the uncommitted diff; list real bugs only"
```

Spawn the reviewer *in the same worktree* but in `plan` mode — it can read everything and change nothing. Feed its findings back to the builder lane. This is the cheapest quality gate that exists: same code, adversarial context.

## Schematic: hotfix lane

Keep a lane whose worktree is based on your release branch (spawn with base ref `main`/`release`). When something breaks in production you already have an isolated, clean checkout with an agent attached — brief it, review, push. No stash-dance in your main working tree.

## Schematic: experiment sandbox

For "what if" work, spawn a worktree and run the session with `bypassPermissions`. Full speed, zero prompts — and the blast radius is one directory you were always going to delete. Force-remove the worktree when done; nothing touches your branches.

## Permission-mode matrix

| Mode | Agent can | Use for |
|---|---|---|
| `plan` | read only | reviews, audits, planning, Q&A about the code |
| `acceptEdits` *(default)* | edit files freely; other tools per policy | normal feature/bugfix lanes |
| `default` | nothing unapproved (headless = most tools denied) | rarely useful here; strictest |
| `bypassPermissions` | everything, no prompts | throwaway worktrees only |

## Working on the go

- Put the machine on **Tailscale**, open `http://<tailscale-ip>:7777` from your phone, set an access key. You now review diffs and dispatch lanes from anywhere; sessions keep running when you lock the phone — they live on the server.
- Add **preview widgets** for each repo's dev server port (start them with `--host`). A lane's change → refresh the widget → see it rendered, all from the phone.
- Phone workflow that works: morning — brief 2–3 lanes from the couch; midday — read result chips and diffs, redirect anyone stuck; evening — commit, push, remove finished worktrees.

## Personalizing an instance

- **Settings tab**: instance name, accent, default model, default permission mode.
- **`private/` overlay** (gitignored): `private.json` merges over settings; `custom.css` restyles anything. Your instance can look and behave like *your* tool while tracking the open-source core with a plain `git pull`.
- Keep your own lane conventions in a `private/PERSONAL-SETUP.md` — which repos, which base branches, which lanes are permanent. Future-you (and future agents) read it.

## Agent behavior comes from the repo

The manager launches agents; the *repo* shapes them — `CLAUDE.md`, `.claude/agents/`, skills and hooks all apply to every session spawned in that repo's worktrees. See [AGENT-CREATION.md](AGENT-CREATION.md).
