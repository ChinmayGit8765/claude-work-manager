# Agent Creation

An "agent" in this manager is a Claude Code session: a `claude` CLI process with a working directory (worktree), a model, a permission mode, and whatever standing instructions the repo gives it. This doc covers how to create good ones — from the spawn dialog outward.

## Layer 0 — the spawn dialog

Every agent starts from **Sessions → +**:

| Field | What it decides |
|---|---|
| Project + worktree | The agent's entire world. Spawn a new worktree per task; share a worktree only for read-only reviewers. |
| Model | Blank = your CLI default. `claude-haiku-4-5` for mechanical chores, `claude-sonnet-5` for day-to-day building, `claude-opus-5` when the task is genuinely hard. |
| Permission mode | The agent's autonomy. See the matrix in [AGENTIC-SETUP.md](AGENTIC-SETUP.md). |
| Session name | Name it after the intent (`feature-login`, `review-pr-42`) — the Sessions list is your fleet view. |

## Layer 1 — the briefing (first message)

The first message is the agent's job description. A shape that consistently works:

```
Goal: add magic-link login alongside password auth.
Context: auth lives in src/auth/; follow the existing session-token pattern.
Constraints: no new dependencies; don't touch the password flow.
Done means: `npm test` passes and you list the files you changed.
```

Goal, context pointer, constraints, definition of done. Agents fail on vague verbs ("improve", "clean up") and thrive on checkable outcomes.

## Layer 2 — standing instructions in the repo

Sessions run the real Claude Code CLI, so everything the repo declares applies automatically to every agent spawned in any of its worktrees:

```
my-repo/
├── CLAUDE.md                  ← project memory: conventions, commands, gotchas
└── .claude/
    ├── agents/                ← custom subagent definitions (see below)
    ├── skills/                ← project skills / slash commands
    └── settings.json          ← tool permissions, hooks
```

`CLAUDE.md` is the highest-leverage file. If every lane keeps re-learning "tests run with `npm run test:unit`, never commit `dist/`", write it there once.

## Layer 3 — reusable agent roles (`.claude/agents/`)

Define named roles the CLI can delegate to, one markdown file each:

```markdown
---
name: reviewer
description: Read-only code reviewer. Use for reviewing diffs before commit.
tools: Read, Grep, Glob, Bash
model: sonnet
---

You review code changes for real defects only: logic errors, security issues,
broken contracts. No style nits. For each finding give file:line, the failure
scenario, and a suggested fix. If the diff is clean, say so in one line.
```

Two ways to use a role from the manager:

1. **Delegation** — any session can fan out to it: "use the reviewer agent on the current diff". The subagent runs inside that session.
2. **Dedicated lane** — spawn a session whose briefing *is* the role ("you are the reviewer for this worktree; review every diff I mention"), in `plan` mode. This gives the role its own card, history, and cost line in the manager.

Roles worth having in most repos: `reviewer` (read-only critic), `test-writer` (writes failing tests from a bug description), `docs-scribe` (updates docs to match a diff).

## Recipes

**Feature builder** — new worktree · `acceptEdits` · default model · ticket-shaped briefing ending in a done-check.

**Reviewer** — same worktree as the builder · `plan` · briefing: "Review the uncommitted diff. Real bugs only, file:line each." Paste its findings into the builder lane.

**Test writer** — new worktree based on the feature branch · `acceptEdits` · "Write failing tests that pin down the bug below, then make them pass without changing public APIs."

**Refactor sweep** — new worktree · `acceptEdits` · haiku-class model · one mechanical rule per lane ("rename X→Y everywhere; run the type checker; commit").

**Overnight experiment** — new worktree · `bypassPermissions` · "Try approach A end-to-end. Leave a SUMMARY.md of what worked." Read the summary over coffee; keep or force-remove.

## Lifecycle of a well-run agent

```
spawn worktree ─▶ brief ─▶ (watch status pill) ─▶ review diff (git button)
      ▲                                              │
      │                                    commit · push · PR · merge
      └────────────── remove worktree ◀──────────────┘   (branch survives)
```

Retire lanes aggressively: a finished agent's value is its branch, not its process. Delete the session (history goes with it), remove the worktree, keep the branch until merged.

## Cost awareness

Every turn's `result` event carries its cost; the manager sums it per session and shows it on each card. Cheap habits: haiku-class models for mechanical lanes, `plan` mode for anything that only needs to read, and briefings that give context pointers instead of making the agent search for everything.
