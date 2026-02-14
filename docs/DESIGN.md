# Pine

A workspace for agentic development.

## Vision

Agentic development is becoming the default way to build software — multiple AI agents working in parallel across features, repos, and roles. But the tooling hasn't caught up. You're still juggling terminal tabs, copy-pasting context between sessions, and losing track of what each agent knows.

Pine is the workspace layer for this. A desktop app where you spawn, organize, and orchestrate terminal sessions — optimized for AI coding agents like Claude Code, but not locked to any specific CLI. Each agent gets a named terminal, a role, and eventually a shared context layer (via Moss) that makes handoffs and coordination actually work. Claude Code gets first-class support (session persistence via `--session-id`), but any CLI tool works.

**Pine is not an IDE.** No editor, no file tree, no LSP. It's the control plane that sits alongside your IDE.

## Projects

### Overview

A **Project** is the top-level container representing a repo or directory. Projects provide git awareness (branch display, remote URL detection) when inside a git repo. Non-git directories work in degraded mode (no branch display, no worktree features).

- **Open Project**: Select a directory via native picker. Pine auto-detects the git root (if inside a repo) and uses it as the project path.
- **Project Switcher**: Dropdown in sidebar header. Switch between projects, open new ones, remove existing ones.
- **Per-project storage**: Each project's state (workspaces, agents) is stored in `~/.pine/projects/<id>.json`. Global state (project list, theme, font size) stays in `~/.pine/state.json`.

### Workspaces

Agents are organized into **Workspaces** within a project. Workspaces replace the old "Group" concept.

- Each workspace has a type: `base` (default) or `worktree` (stubbed for Phase B)
- Base workspaces use the project's root path as their working directory
- Workspaces track and display the current git branch
- Collapsible in the sidebar

### Agents (Tabs)

- Each agent is an embedded terminal running a Claude Code session
- Tied to a session ID (supports `claude --session-id <id>`)
- User can name agents (display name, doesn't affect the session)
- CWD defaults to workspace path, with optional per-agent override
- "New Agent" generates a UUID, spawns `claude --session-id <uuid>` — Pine owns the ID before the process starts
- Status: **alive** (process running) or **dead** (process exited)
- Attached state: **attached** (visible in tab bar) or **detached** (running in background, no tab). `attached` is runtime-only, not persisted — all agents start as attached on load.
- **Attached** agents appear in the tab bar. Closing a tab **detaches** the agent (hides tab, PTY keeps running) rather than killing it.
- **Detached** agents show an amber dot in the sidebar. Clicking reattaches them to the tab bar.
- **Agent overflow menu** (⋮) in the sidebar provides: Stop Agent (kills PTY), Remove (deletes from Pine), Copy Session ID.
- "Stop" kills the PTY via `pty.destroy()`. "Remove" kills the PTY and deletes the agent from state entirely (with confirmation dialog).

### Bottom Panel (Utility Shells)

- Togglable panel below the main terminal area for utility shell sessions (git, bun test, ls)
- Toggle via `Cmd+J` or **Terminal** menu in the macOS menu bar
- Each shell spawns the user's default `$SHELL` in the project directory (falls back to `$HOME` if no project)
- Own mini tab bar for multiple shells, with "+" button to add more
- Shells are **ephemeral** — not persisted across restarts
- Closing the last shell closes the panel; reopening creates a fresh shell
- Panel stays mounted when hidden (preserves scrollback on toggle)

### Settings

- **Theme:** Light/dark mode toggle, persisted across restarts
- **Font size:** Terminal font size (8–32px, default 13). Adjustable via Settings stepper, `Cmd+=`/`Cmd+-`/`Cmd+0`, or View menu. Persisted across restarts. Applied to all terminals live.
- Settings accessible from sidebar gear icon, appears as a tab

### Session Persistence

- App remembers all projects, workspaces, agents, session IDs, theme, and font size across restarts
- Reopening an agent resumes the Claude Code session via `--resume`
- Global state stored at `~/.pine/state.json`
- Per-project state stored at `~/.pine/projects/<id>.json`
- Bottom shells are NOT persisted (ephemeral)

### Layout

```
┌──────────────────┬─[Agent 1]─[Agent 2]─[⚙]──────┐
│ [▼ my-app      ] │                                │
│──────────────────│   Claude Code session          │
│ ▾ main (base)    │                                │
│   ● backend      │                                │
│   ● tests        │                                │
│   + New agent    │                                │
│──────────────────├─[Shell 1]─[Shell 2]─[+]───────┤
│ + New workspace  │ $ bun test                     │
│ ⚙ Settings       │                                │
└──────────────────┴────────────────────────────────┘
```

- **Left sidebar:** Project selector, workspaces and agents, collapsible. Settings gear icon.
- **Tab bar:** Active agent tabs with close buttons, settings tab. Drag region for window movement.
- **Main area:** Terminal for the selected agent (vertical Allotment split with bottom panel).
- **Bottom panel:** Utility shell terminals, hidden by default.
- **Visual indicators:** Agent status dot in sidebar — green (alive + attached), amber (alive + detached), gray (dead). Git branch badge on workspaces. Overflow menu (⋮) per agent.

### Data Model

```
GlobalPersistedState (state.json)
  ├── activeProjectId: string | null
  ├── projects: ProjectMeta[]   — { id, name, path }
  ├── theme: 'light' | 'dark'
  └── fontSize: number

ProjectPersistedState (projects/<id>.json)
  ├── id: string
  ├── name: string
  ├── path: string              — repo root or directory
  ├── remote: string | null     — git remote URL, null if non-git
  ├── activeAgentId: string | null
  └── workspaces: Workspace[]

Workspace
  ├── id: string
  ├── name: string
  ├── type: 'base' | 'worktree'
  ├── branch: string            — current git branch, '' if non-git
  ├── path: string              — = project.path for base
  ├── collapsed: boolean
  └── agents: Agent[]

Agent
  ├── id: string
  ├── name: string (user-set)
  ├── sessionId: string (claude code session ID)
  ├── cwd: string | null (optional override, defaults to workspace.path)
  ├── status: "alive" | "dead"
  ├── ptyId: string | null (runtime only, not persisted)
  ├── attached: boolean (runtime only, not persisted — defaults to true)
  ├── createdAt: number (epoch ms)
  └── lastActiveAt: number (epoch ms)

BottomShell (ephemeral, not persisted)
  ├── id: string
  ├── name: string ("Shell 1", "Shell 2", ...)
  └── ptyId: string
```

### Process Lifecycle

- **Closing an agent tab detaches it** — hides from tab bar, PTY keeps running in background. The xterm instance stays mounted (`visibility: hidden`) and continues receiving PTY output.
- **Stopping an agent** (via sidebar overflow menu) kills its PTY process (SIGHUP → SIGKILL after 3s timeout). Detaches first so the tab disappears immediately.
- **Removing an agent** (via sidebar overflow menu) kills its PTY and deletes the agent from state entirely.
- Quitting Pine sends SIGKILL to all live PTYs (agents + bottom shells) via `destroyAll()`. SIGKILL is used instead of the graceful SIGHUP→timeout→SIGKILL because Electron exits before the timeout fires, which would leave orphaned processes blocking session IDs.
- On launch, any PTYs still in the main process map (e.g., from HMR reload) are killed via `pty.list()`. Note: this does NOT recover truly orphaned OS processes from a prior crash — those are cleaned up by the OS when their parent (Electron) exited.
- All agents are marked dead (and attached) on startup; user clicks to resume via `--resume` (or `--session-id` if no session file exists yet)
- If a detached agent's PTY exits (crash, timeout, `/exit`), the exit listener marks it dead and sets `attached: true` so it shows as a resumable gray dot in the sidebar.
- Bottom shells register `onExit` listeners — if the process exits naturally (e.g., user types `exit`), the shell tab is auto-removed
- `beforeunload` handler: flushes both global and project state synchronously, then destroys all bottom shell PTYs with exit listener cleanup
- Switching projects: saves current project, kills all alive agent PTYs, loads new project (all agents dead)

### Terminal Management

- One xterm.js + PTY instance per session (agents and bottom shells)
- All agent terminals stay in the DOM; active one is `visibility:visible`, rest are `visibility:hidden` (preserves dimensions and scrollback)
- Bottom panel stays mounted when hidden (Allotment `visible` prop) to preserve shell scrollback across toggles

### Non-Goals

- No Claude Code output parsing
- No cross-platform support
- No agent-to-agent communication
- No file browser or editor

---

## Tech

### Stack: Electron + React + xterm.js + node-pty

| Layer | Choice | Why |
|-------|--------|-----|
| **Framework** | Electron | xterm.js and node-pty run natively — no bridge layer. |
| **Terminal** | xterm.js v6 | Handles escape sequences, resize, scrollback. |
| **PTY** | node-pty | Handles spawn, resize, signals, cleanup out of the box. |
| **Frontend** | React | UI for sidebar, project/workspace/agent management. |
| **State** | Zustand | Lightweight store with selector-based re-renders. |
| **Layout** | Allotment | Split pane layout (sidebar/main, main/bottom panel). |
| **Storage** | JSON files | `~/.pine/state.json` (global) + `~/.pine/projects/<id>.json` (per-project). |
| **Platform** | macOS first | Electron supports cross-platform, so Linux/Windows are possible later without a rewrite. |

---

## Architecture

### Electron Process Model

```
Main Process (Node.js)          Preload (contextBridge)       Renderer (React)
├── pty-manager.ts              └── index.ts                  ├── App.tsx (Allotment layout)
├── git-service.ts                  exposes window.api        ├── store/app-store.ts (Zustand)
├── ipc.ts (handler registry)      namespaces: pty, state,   ├── hooks/useShortcuts.ts
└── index.ts (app lifecycle,       git, project, app, menu    └── components/
     menu bar)                                                    TabBar, Sidebar,
                                                                  AgentMenu, Terminal,
                                                                  BottomPanel, SettingsPanel...
```

**IPC pattern:** Renderer calls `window.api.*` → preload uses `ipcRenderer.invoke()` / `.send()` → main process handlers in `ipc.ts` delegate to `PtyManager` or `GitService`. High-frequency channels (PTY write/resize/destroy) use fire-and-forget `send()`; request-response channels (create, list, reattach, git ops) use `invoke()`.

**Menu IPC:** Main process menu items send events to renderer via `webContents.send()`. Renderer listens via `window.api.menu.*` callbacks (e.g., `onToggleTerminal`, `onNewTerminal`).

### IPC Channels

```
PTY channels:
  pty:create          invoke    Spawn a PTY (returns ptyId)
  pty:write           send      Write data to PTY
  pty:resize          send      Resize PTY (cols, rows)
  pty:destroy         send      Kill PTY (SIGHUP → SIGKILL)
  pty:list            invoke    List all live PTY IDs
  pty:reattach        invoke    Reattach renderer to existing PTY
  pty:data:{id}       event     PTY stdout data (main → renderer)
  pty:exit:{id}       event     PTY process exited (main → renderer)

State channels:
  state:save          invoke    Async save global state to ~/.pine/state.json
  state:save-sync     sendSync  Sync save (used in beforeunload)
  state:load          invoke    Load global state from disk

Git channels:
  git:is-repo         invoke    Check if directory is inside a git repo
  git:get-root        invoke    Get git repo root (--show-toplevel)
  git:get-branch      invoke    Get current branch (--abbrev-ref HEAD)
  git:get-remote      invoke    Get origin remote URL

Project channels:
  project:save        invoke    Async save project to ~/.pine/projects/<id>.json
  project:save-sync   sendSync  Sync save (used in beforeunload)
  project:load        invoke    Load project from disk
  project:delete      invoke    Delete project file from disk

App channels:
  app:select-directory        invoke  Open native directory picker
  app:claude-session-exists   invoke  Check if Claude session file exists on disk

Menu channels (main → renderer):
  menu:toggle-terminal  event   Toggle bottom panel
  menu:new-terminal     event   Create new bottom shell
  menu:zoom-in          event   Increase terminal font size
  menu:zoom-out         event   Decrease terminal font size
  menu:zoom-reset       event   Reset terminal font size to default
```

### State Persistence

- **Zustand store** with debounced save (500ms) on state changes — writes both global and project files
- **Sync flush** on `beforeunload` via `ipcRenderer.sendSync` → `writeFileSync` for both files
- **Atomic writes**: main process writes to `.tmp`, renames to final path
- **Global persisted slice** contains: project list, active project ID, theme, font size
- **Project persisted slice** strips runtime fields (`ptyId`, `attached`) and writes all agents as `status: "dead"`
- **Hydration**: on startup, kills any PTYs remaining in the main process map (HMR cleanup), loads global state, then loads active project if one exists, marks all agents dead
- **Theme** and **font size** are global; bottom shells are not persisted

### Git Service

Read-only service in main process. Shells out to `git` via `execFile`:
- `isRepo(cwd)` — `git rev-parse --is-inside-work-tree`
- `getRoot(cwd)` — `git rev-parse --show-toplevel`
- `getCurrentBranch(cwd)` — `git rev-parse --abbrev-ref HEAD`
- `getRemoteUrl(cwd)` — `git remote get-url origin`

Each method: try/catch → return null/'' on failure. No error dialogs from main process.

### PTY Lifecycle

- `PtyManager` maintains `Map<id, PtyInstance>` in main process
- `create(cwd, webContents, command?)` spawns via node-pty, streams data over `pty:data:{id}` channel
- PTY env inherits `process.env` but strips `CLAUDECODE` to prevent false "nested sessions" detection when Pine is launched from within a Claude Code session
- When `command` is omitted, spawns `$SHELL` (used by bottom shells)
- `destroy()` sends SIGHUP, then SIGKILL after 3s timeout
- `reattach(ptyId, webContents)` updates renderer reference + SIGWINCH to trigger TUI redraw
- Process exit sends `pty:exit:{id}` event → renderer updates agent status to dead (or removes bottom shell)
- `destroyAll()` called on `before-quit` — sends SIGKILL to all PTYs immediately (no grace period, since Electron is exiting)

### Session Management

- **New agent**: Pine generates UUID → spawns `claude --session-id <uuid>` → stores UUID in state
- **Resume agent**: checks if session file exists on disk (`~/.claude/projects/<encoded-path>/<sessionId>.jsonl`). If yes, spawns `claude --resume <sessionId>`. If no (agent was created but user never sent a message), spawns `claude --session-id <sessionId>` to start fresh.
  - **NOTE:** The encoded path (e.g., `-Users-foo-myproject`) is derived by mirroring Claude Code's internal project path encoding. This is a brittle coupling — if Claude Code changes its encoding scheme, the existence check silently returns false and falls back to `--session-id`, which then errors with "session ID already in use." See: https://github.com/anthropics/claude-code/issues/5524
  - The lookup uses `workspace.path` (= git root), not `agent.cwd`, because Claude Code resolves its project path to the git root regardless of launch CWD.
- `--session-id` is for new sessions only (errors if session already exists). `--resume` loads an existing session.
- No stdout parsing — Pine owns the session ID before the process starts

### Menu Bar

```
Pine | Edit | View | Terminal | Window
               ├── Zoom In       ⌘=
               ├── Zoom Out      ⌘-
               ├── Reset Zoom    ⌘0
               └── (dev tools in dev mode)
                      ├── Toggle Terminal  ⌘J
                      └── New Terminal
```

---

## Design Principles

- **Local-first.** Everything runs and stores locally. No accounts, no cloud, no telemetry.
- **Terminal-native.** Any CLI works. Claude Code gets first-class features (session resume), but Pine is a terminal workspace, not a Claude Code wrapper.
- **Workspace > IDE.** Pine organizes agents, not files. Your IDE is still your IDE.
- **Workspace stands alone.** Even without Moss, Pine should be useful as a session workspace.
