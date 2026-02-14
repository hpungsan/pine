# Pine

A workspace for agentic development.

## Vision

Agentic development is becoming the default way to build software — multiple AI agents working in parallel across features, repos, and roles. But the tooling hasn't caught up. You're still juggling terminal tabs, copy-pasting context between sessions, and losing track of what each agent knows.

Pine is the workspace layer for this. A desktop app where you spawn, organize, and orchestrate terminal sessions — optimized for AI coding agents like Claude Code, but not locked to any specific CLI. Each agent gets a named terminal, a role, and eventually a shared context layer (via Moss) that makes handoffs and coordination actually work. Claude Code gets first-class support (session persistence via `--session-id`), but any CLI tool works.

**Pine is not an IDE.** No editor, no file tree, no LSP. It's the control plane that sits alongside your IDE.

## Workspace

### Agents (Tabs)

- Each agent is an embedded terminal running a Claude Code session
- Tied to a session ID (supports `claude --session-id <id>`)
- User can name agents (display name, doesn't affect the session)
- Tracks working directory per agent
- "New Agent" generates a UUID, spawns `claude --session-id <uuid>` — Pine owns the ID before the process starts
- Status: **alive** (process running) or **dead** (process exited)
- Active agents appear in a **tab bar** above the main terminal area, with close buttons

### Groups

- Agents can be organized into collapsible groups (toggle via sidebar)
- Groups have user-defined names (e.g., "backend refactor", "frontend v2")
- Drag-and-drop reordering within and across groups (Phase 2)

### Bottom Panel (Utility Shells)

- Togglable panel below the main terminal area for utility shell sessions (git, bun test, ls)
- Toggle via `Cmd+J` or **Terminal** menu in the macOS menu bar
- Each shell spawns the user's default `$SHELL` in `$HOME` — not a Claude Code session
- Own mini tab bar for multiple shells, with "+" button to add more
- Shells are **ephemeral** — not persisted across restarts
- Closing the last shell closes the panel; reopening creates a fresh shell
- Panel stays mounted when hidden (preserves scrollback on toggle)

### Settings

- **Theme:** Light/dark mode toggle, persisted across restarts
- **Font size:** Terminal font size (8–32px, default 13). Adjustable via Settings stepper, `Cmd+=`/`Cmd+-`/`Cmd+0`, or View menu. Persisted across restarts. Applied to all terminals live.
- Settings accessible from sidebar gear icon, appears as a tab

### Session Persistence

- App remembers all agents, groups, session IDs, theme, and font size across restarts
- Reopening an agent resumes the Claude Code session via `--session-id`
- State stored as JSON at `~/.pine/state.json`
- Bottom shells are NOT persisted (ephemeral)

### Layout

```
┌──────────┬─[Agent 1]─[Agent 2]─[⚙]──────┐
│          │                                │
│ Sidebar  │   Claude Code session          │
│          │                                │
│          ├─[Shell 1]─[Shell 2]─[+]───────┤
│          │ $ bun test                     │
└──────────┴────────────────────────────────┘
```

- **Left sidebar:** Groups and agents, collapsible, click to switch. Settings gear icon.
- **Tab bar:** Active agent tabs with close buttons, settings tab. Drag region for window movement.
- **Main area:** Terminal for the selected agent (vertical Allotment split with bottom panel).
- **Bottom panel:** Utility shell terminals, hidden by default.
- **Visual indicators:** Process alive/dead per agent (green dot in sidebar and tab bar).

### Data Model

```
Workspace
  ├── groups: Group[]
  └── activeAgentId: string | null

Group
  ├── id: string
  ├── name: string
  ├── collapsed: boolean
  └── agents: Agent[]

Agent
  ├── id: string
  ├── name: string (user-set)
  ├── sessionId: string (claude code session ID)
  ├── cwd: string (working directory)
  ├── status: "alive" | "dead"
  ├── ptyId: string | null (runtime only, not persisted)
  ├── createdAt: number (epoch ms)
  └── lastActiveAt: number (epoch ms)

BottomShell (ephemeral, not persisted)
  ├── id: string
  ├── name: string ("Shell 1", "Shell 2", ...)
  └── ptyId: string

PersistedState (written to ~/.pine/state.json)
  ├── groups: Group[] (agents written with status: "dead", no ptyId)
  ├── activeAgentId: string | null
  ├── theme: "light" | "dark"
  └── fontSize: number (default 13)
```

### Process Lifecycle

- Closing an agent tab kills its PTY process (SIGHUP → SIGKILL after 3s timeout)
- Quitting Pine sends SIGHUP to all live PTYs (agents + bottom shells) before exit
- On launch, any PTYs still in the main process map (e.g., from HMR reload) are killed via `pty.list()`. Note: this does NOT recover truly orphaned OS processes from a prior crash — those are cleaned up by the OS when their parent (Electron) exited.
- All agents are marked dead on startup; user clicks to resume via `--session-id`
- Bottom shells register `onExit` listeners — if the process exits naturally (e.g., user types `exit`), the shell tab is auto-removed
- `beforeunload` handler: flushes persisted state synchronously, then destroys all bottom shell PTYs with exit listener cleanup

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
| **Frontend** | React | UI for sidebar, groups, agent management. |
| **State** | Zustand | Lightweight store with selector-based re-renders. |
| **Layout** | Allotment | Split pane layout (sidebar/main, main/bottom panel). |
| **Storage** | JSON file (`~/.pine/state.json`) | Simple, human-readable. Upgrade to SQLite if needed later. |
| **Platform** | macOS first | Electron supports cross-platform, so Linux/Windows are possible later without a rewrite. |

---

## Architecture

### Electron Process Model

```
Main Process (Node.js)          Preload (contextBridge)       Renderer (React)
├── pty-manager.ts              └── index.ts                  ├── App.tsx (Allotment layout)
├── ipc.ts (handler registry)       exposes window.api        ├── store/app-store.ts (Zustand)
└── index.ts (app lifecycle,        namespaces: pty,          ├── hooks/useShortcuts.ts
     menu bar)                      state, app, menu          └── components/
                                                                  TabBar, Sidebar,
                                                                  Terminal, BottomPanel,
                                                                  SettingsPanel...
```

**IPC pattern:** Renderer calls `window.api.*` → preload uses `ipcRenderer.invoke()` / `.send()` → main process handlers in `ipc.ts` delegate to `PtyManager`. High-frequency channels (PTY write/resize/destroy) use fire-and-forget `send()`; request-response channels (create, list, reattach) use `invoke()`.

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
  state:save          invoke    Async save to ~/.pine/state.json
  state:save-sync     sendSync  Sync save (used in beforeunload)
  state:load          invoke    Load state from disk

App channels:
  app:select-directory  invoke  Open native directory picker

Menu channels (main → renderer):
  menu:toggle-terminal  event   Toggle bottom panel
  menu:new-terminal     event   Create new bottom shell
  menu:zoom-in          event   Increase terminal font size
  menu:zoom-out         event   Decrease terminal font size
  menu:zoom-reset       event   Reset terminal font size to default
```

### State Persistence

- **Zustand store** with debounced save (500ms) on state changes
- **Sync flush** on `beforeunload` via `ipcRenderer.sendSync` → `writeFileSync`
- **Atomic writes**: main process writes to `state.json.tmp`, renames to `state.json`
- **Persisted slice** strips runtime fields (`ptyId`) and writes all agents as `status: "dead"`
- **Hydration**: on startup, kills any PTYs remaining in the main process map (HMR cleanup), loads state from disk, marks all agents dead
- **Theme** and **font size** are persisted; bottom shells are not

### PTY Lifecycle

- `PtyManager` maintains `Map<id, PtyInstance>` in main process
- `create(cwd, webContents, command?)` spawns via node-pty, streams data over `pty:data:{id}` channel
- When `command` is omitted, spawns `$SHELL` (used by bottom shells)
- `destroy()` sends SIGHUP, then SIGKILL after 3s timeout
- `reattach(ptyId, webContents)` updates renderer reference + SIGWINCH to trigger TUI redraw
- Process exit sends `pty:exit:{id}` event → renderer updates agent status to dead (or removes bottom shell)
- `destroyAll()` called on `before-quit` for clean shutdown

### Session Management

- **New agent**: Pine generates UUID → spawns `claude --session-id <uuid>` → stores UUID in state
- **Resume agent**: spawns `claude --session-id <sessionId>` when user clicks a dead agent
- Both paths use `--session-id` (not `--resume`). `--session-id` loads an existing session if one exists on disk, or creates a fresh one if not. This avoids an edge case where a user creates an agent, never sends a message (no session file written), and tries to reopen — `--resume` would fail, `--session-id` gracefully starts fresh.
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
