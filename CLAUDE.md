# Pine

A workspace for agentic development. Desktop app (Electron) for managing Claude Code sessions.

## Project Structure

```
CLAUDE.md                — Project context for Claude Code
docs/DESIGN.md           — Design doc (Phase 1 spec, data model, tech)
docs/BACKLOG.md          — Deferred features, Phase 2/3
dev/phase1.md            — Phase 1 implementation plan + milestones
src/
  shared/
    ipc-channels.ts      — IPC channel name constants
  main/
    index.ts             — App lifecycle, window, menu
    ipc.ts               — IPC handler registry (PTY, state, app)
    pty-manager.ts       — PTY spawn/write/resize/destroy/reattach
  preload/
    index.ts             — contextBridge API (pty, state, app)
  renderer/
    index.html           — HTML entry with CSP
    index.tsx            — React entry + hydration
    env.d.ts             — Type declarations
    App.tsx              — Allotment layout (sidebar + terminal)
    App.module.css
    styles/
      design-tokens.css  — Color/spacing tokens (Tokyo Night palette)
      global.css         — Resets, scrollbar, Allotment overrides
    store/
      types.ts           — Group, Agent, Workspace, AppState
      app-store.ts       — Zustand store + persistence
    components/
      Sidebar/
        Sidebar.tsx      — Groups > Agents navigation
        ConfirmDialog.tsx — Delete confirmation modal
        NewAgentDialog.tsx — Name + CWD picker
      Terminal/
        TerminalPanel.tsx — xterm.js + PTY bridge
```

## Tech Stack

- **Electron** — Desktop framework
- **React** — Frontend UI
- **xterm.js v6** — Terminal emulation (with FitAddon + WebglAddon)
- **node-pty** — PTY management
- **Zustand** — State management
- **Allotment** — Split pane layout
- **JSON** at `~/.pine/state.json` — State persistence
- **macOS first** — Cross-platform possible later via Electron

## Dev Commands

```
bun install && bun run rebuild   # First-time setup
bun run dev                      # Run in development
bun run build                    # Production build check
```

## Key Concepts

- **Agent** — A named terminal session running Claude Code. Has a session ID for `--resume`.
- **Group** — A collapsible folder of agents.
- **Workspace** — Top-level container. Persisted to `~/.pine/state.json`.

## Design Decisions

- Pine is Claude Code first. Session ID capture and `--resume` are core.
- Pine is not an IDE. No editor, no file tree, no LSP.
- Local-first. No accounts, no cloud, no telemetry.
- Each agent is a separate PTY + xterm.js instance.
- All terminals stay in the DOM (`visibility:hidden`), only active one is visible. Preserves dimensions and scrollback.
- Agents marked dead on startup. Click to resume. No orphan PTY reconciliation.
- Constellagent (`/Users/hpungsan/constellagent/desktop/`) is the reference codebase for patterns.

## Current Phase

**Phase 1: Workspace (MVP)** — Implemented. Session management UI with agents, groups, persistence, sidebar.

Read `docs/DESIGN.md` for full Phase 1 spec. Read `docs/BACKLOG.md` for Phase 2+ and deferred features.
