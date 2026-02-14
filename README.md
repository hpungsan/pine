# Pine

A workspace for agentic development.

Spawn, organize, and manage Claude Code sessions in a desktop app. Each agent gets a named terminal, grouping, and session persistence. Close the app, reopen, click an agent — you're back in the same conversation.

Not an IDE — the control plane that sits alongside your IDE.

## Features

- **Agents** — Each agent is an embedded terminal running a Claude Code session
- **Naming** — Label agents however you want
- **Groups** — Organize agents into collapsible folders (by project, feature, whatever)
- **Persistence** — Session IDs saved across restarts, resume via `claude --session-id`
- **Status** — See which agents are running or stopped

## Tech

- [Electron](https://www.electronjs.org/) (desktop framework)
- [React](https://react.dev/) (frontend UI)
- [xterm.js](https://xtermjs.org/) (terminal emulation)
- [node-pty](https://github.com/microsoft/node-pty) (PTY management)
- Local state at `~/.pine/`
- macOS first

## Development

```bash
bun install && bun run rebuild   # First-time setup
bun run dev                      # Run in development
bun run build                    # Production build check
```

Requires [Bun](https://bun.sh/) and [Claude Code](https://docs.anthropic.com/en/docs/claude-code) installed.

## Status

Phase 1 (MVP) implemented — session management, groups, persistence, sidebar.
