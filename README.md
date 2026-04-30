# Pine

A workspace for agentic development.

Spawn, organize, and manage Claude Code sessions in a desktop app. Each agent gets a named terminal, organized into projects and workspaces. Close the app, reopen, click an agent — you're back in the same conversation.

Not an IDE — the control plane that sits alongside your IDE.

## Features

- **Projects** — Open any directory as a project, auto-detects git root. Clone from URL or GitHub.
- **Workspaces** — Organize agents into collapsible folders within a project
- **Worktrees** — Create isolated workspaces on separate branches via `git worktree`
- **Agents** — Each agent is an embedded terminal running a Claude Code session
- **Naming** — Label agents however you want
- **Persistence** — Session IDs saved across restarts, resume via `claude --resume`
- **Git awareness** — Shows current branch per workspace, auto-refreshes on focus
- **Status** — See which agents are running or stopped
- **Bottom shells** — Ephemeral utility terminals for quick commands

## Tech

- [Electron](https://www.electronjs.org/) (desktop framework)
- [React](https://react.dev/) (frontend UI)
- [xterm.js](https://xtermjs.org/) (terminal emulation)
- [node-pty](https://github.com/microsoft/node-pty) (PTY management)
- [Zustand](https://zustand.docs.pmnd.rs/) (state management)
- Local state at `~/.pine/` (global `state.json` + per-project `projects/<id>.json`)
- macOS first

## Development

```bash
bun install && bun run rebuild   # First-time setup
bun run dev                      # Run in development
bun run build                    # Production build check
bun test                         # Unit tests
bun run test:e2e                 # E2E tests (Playwright + Electron)
```

Requires [Bun](https://bun.sh/) and [Claude Code](https://docs.anthropic.com/en/docs/claude-code) installed.

## Status

Worktree support implemented — create worktree workspaces with isolated directories and branches, branch picker, non-destructive removal by default (opt-in disk deletion), dirty worktree warnings, stale worktree pruning, branch-missing indicators, auto-refresh git info. Worktree health detection: missing directories shown as strikethrough/red, merged branches shown with green badge.
