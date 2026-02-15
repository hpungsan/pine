# Pine

A workspace for agentic development. Desktop app (Electron) for managing Claude Code sessions.

## Project Structure

```
CLAUDE.md                — Project context for Claude Code
docs/DESIGN.md           — Design doc (spec, data model, tech)
docs/BACKLOG.md          — Deferred features, Phase 2/3
dev/BUILD.md             — Build & rebuild notes
src/
  shared/
    constants.ts         — Shared constants (UUID_RE)
    ipc-channels.ts      — IPC channel name constants
  main/
    index.ts             — App lifecycle, window, menu bar (Terminal menu)
    ipc.ts               — IPC handler registry (PTY, state, git, project)
    session-utils.ts     — Pure functions for session path encoding, JSONL parsing
    pty-manager.ts       — PTY spawn/write/resize/destroy/reattach
    git-service.ts       — Read-only git operations (branch, remote, root)
  preload/
    index.ts             — contextBridge API (pty, state, git, project, app, menu)
  renderer/
    index.html           — HTML entry with CSP
    index.tsx            — React entry + hydration
    env.d.ts             — Type declarations
    App.tsx              — Allotment layout (sidebar + main + bottom panel)
    App.module.css
    styles/
      design-tokens.css  — Color/spacing tokens
      global.css         — Resets, scrollbar, Allotment overrides
    hooks/
      useShortcuts.ts    — Menu event listeners (Cmd+J toggle, new terminal)
    store/
      types.ts           — Project, Workspace, Agent, AppState
      app-store.ts       — Zustand store + persistence + project/workspace actions
    components/
      Sidebar/
        Sidebar.tsx      — Project selector + Workspaces > Agents navigation
        AgentMenu.tsx    — Agent overflow menu (⋮): stop, remove, copy session ID
        SettingsPanel.tsx — Theme toggle
        ConfirmDialog.tsx — Delete confirmation modal
        NewAgentDialog.tsx — Agent name input
        NewWorkspaceDialog.tsx — Workspace name + type
      TabBar/
        TabBar.tsx       — Agent tabs + settings tab + close buttons
      Terminal/
        TerminalPanel.tsx — xterm.js + PTY bridge (shared by agents + shells)
      BottomPanel/
        BottomPanel.tsx  — Utility shell panel (mini tab bar + terminals)
```

## Tech Stack

- **Electron** — Desktop framework
- **React** — Frontend UI
- **xterm.js v6** — Terminal emulation (with FitAddon + WebglAddon)
- **node-pty** — PTY management
- **Zustand** — State management
- **Allotment** — Split pane layout
- **JSON** — `~/.pine/state.json` (global) + `~/.pine/projects/<id>.json` (per-project)
- **macOS first** — Cross-platform possible later via Electron

## Dev Commands

```
bun install && bun run rebuild   # First-time setup
bun run dev                      # Run in development
bun run build                    # Production build check
bun test                         # Run unit tests
```

## Key Concepts

- **Project** — A repo or directory opened in Pine. Top-level container. Has git awareness (branch, remote URL) when inside a git repo. Non-git directories work in degraded mode.
- **Workspace** — A collapsible folder of agents within a project. Has a type (`base` or `worktree` — worktree not implemented yet). Tracks current git branch.
- **Agent** — A named terminal session running Claude Code. Has a session ID (`--session-id` for new, `--resume` for existing). CWD defaults to workspace path.
- **Bottom Shell** — An ephemeral utility shell (not Claude Code). Not persisted. Opens in project directory.

## Data Model

```
GlobalPersistedState (state.json)
  ├── activeProjectId: string | null
  ├── projects: ProjectMeta[]   — { id, name, path }
  ├── theme: 'light' | 'dark'
  ├── fontSize: number
  └── uiScale: number           — UI text scale multiplier (0.8–1.4, default 1.0)

ProjectPersistedState (projects/<id>.json)
  ├── id, name, path
  ├── remote: string | null     — git remote URL
  ├── activeAgentId: string | null
  └── workspaces: Workspace[]

Workspace
  ├── id, name
  ├── type: 'base' | 'worktree'
  ├── branch: string            — current git branch, '' if non-git
  ├── path: string              — directory path
  ├── collapsed: boolean
  └── agents: Agent[]

Agent
  ├── id, name
  ├── sessionId: string
  ├── cwd: string | null        — reserved for future override; currently unused
  ├── status: 'alive' | 'dead'
  ├── ptyId: string | null      — runtime only
  ├── attached: boolean          — runtime only, defaults true (tab visible vs background)
  ├── createdAt, lastActiveAt: number
```

## Design Decisions

- Pine is Claude Code first. Session ID capture (`--session-id` for new, `--resume` for existing) is core.
- Pine is not an IDE. No editor, no file tree, no LSP.
- Local-first. No accounts, no cloud, no telemetry.
- Each agent is a separate PTY + xterm.js instance.
- All terminals stay in the DOM (`visibility:hidden`), only active one is visible. Preserves dimensions and scrollback. Detached agents also stay mounted to keep receiving PTY output.
- Bottom panel stays mounted when hidden (Allotment `visible` prop) to preserve shell scrollback.
- Agents marked dead on startup. Click to resume. Orphan PTYs killed on hydration.
- Bottom shells register `onExit` listeners for auto-cleanup on natural exit.
- Per-project storage: global state in `state.json`, project data in `projects/<id>.json`.
- Git awareness via `GitService` — shells out to `git` via `execFile`. Non-git directories allowed (degraded mode).
- Project switcher in sidebar header. Opening a directory auto-detects git root.

## Current Phase

**Project Model + Git Awareness** — Implemented. Restructured data model from `Group → Agent` to `Project → Workspace → Agent`. Per-project storage. Git branch display. Project switcher.

Read `docs/DESIGN.md` for full spec. Read `docs/BACKLOG.md` for deferred features.
