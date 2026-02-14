# Pine

A workspace for agentic development.

## Vision

Agentic development is becoming the default way to build software — multiple AI agents working in parallel across features, repos, and roles. But the tooling hasn't caught up. You're still juggling terminal tabs, copy-pasting context between sessions, and losing track of what each agent knows.

Pine is the workspace layer for this. A desktop app where you spawn, organize, and orchestrate terminal sessions — optimized for AI coding agents like Claude Code, but not locked to any specific CLI. Each agent gets a named terminal, a role, and eventually a shared context layer (via Moss) that makes handoffs and coordination actually work. Claude Code gets first-class support (session persistence via `--resume`), but any CLI tool works.

**Pine is not an IDE.** No editor, no file tree, no LSP. It's the control plane that sits alongside your IDE.

## Workspace

### Agents (Tabs)

- Each agent is an embedded terminal running a Claude Code session
- Tied to a session ID (supports `claude --resume <id>`)
- User can name agents (display name, doesn't affect the session)
- Tracks working directory per agent
- "New Agent" generates a UUID, spawns `claude --session-id <uuid>` — Pine owns the ID before the process starts
- Status: **alive** (process running) or **dead** (process exited)

### Groups

- Agents can be organized into collapsible groups
- Groups have user-defined names (e.g., "backend refactor", "frontend v2")
- Drag-and-drop reordering within and across groups (Phase 2)

### Session Persistence

- App remembers all agents, groups, and session IDs across restarts
- Reopening an agent resumes the Claude Code session via `--resume`
- State stored as JSON at `~/.pine/state.json`

### Layout

- **Left sidebar:** Groups and agents, collapsible, click to switch
- **Main area:** Terminal for the selected agent
- **Visual indicators:** Process alive/dead per agent

### Data Model

```
Workspace
  └── groups: Group[]

Group
  ├── id: string
  ├── name: string
  ├── order: number (explicit position for drag-and-drop persistence)
  └── agents: Agent[]

Agent
  ├── id: string
  ├── name: string (user-set)
  ├── sessionId: string (claude code session ID)
  ├── cwd: string (working directory)
  ├── status: "alive" | "dead"
  ├── order: number (position within group)
  ├── createdAt: number (epoch ms)
  └── lastActiveAt: number (epoch ms, updated on process activity)
```

### Process Lifecycle

- Closing an agent tab kills its PTY process (SIGHUP → SIGKILL after timeout)
- Quitting Pine sends SIGHUP to all live PTYs before exit
- On launch, all agents are marked dead (no orphan PTY reconciliation in Phase 1)
- User clicks a dead agent to resume via `--resume`

### Terminal Management

- One xterm.js + PTY instance per session
- All terminals stay in the DOM; active one is `visibility:visible`, rest are `visibility:hidden` (preserves dimensions and scrollback)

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
| **Storage** | JSON file (`~/.pine/state.json`) | Simple, human-readable. Upgrade to SQLite if needed later. |
| **Platform** | macOS first | Electron supports cross-platform, so Linux/Windows are possible later without a rewrite. |

---

## Architecture

### Electron Process Model

```
Main Process (Node.js)          Preload (contextBridge)       Renderer (React)
├── pty-manager.ts              └── index.ts                  ├── App.tsx (Allotment layout)
├── ipc.ts (handler registry)       exposes window.api        ├── store/app-store.ts (Zustand)
└── index.ts (app lifecycle)        namespaces: pty,          └── components/
                                    state, app                    Terminal, Sidebar...
```

**IPC pattern:** Renderer calls `window.api.*` → preload uses `ipcRenderer.invoke()` / `.send()` → main process handlers in `ipc.ts` delegate to `PtyManager`. High-frequency channels (PTY write/resize/destroy) use fire-and-forget `send()`; request-response channels (create, list, reattach) use `invoke()`.

### State Persistence

- **Zustand store** with debounced save (500ms) on state changes
- **Sync flush** on `beforeunload` via `ipcRenderer.sendSync` → `writeFileSync`
- **Atomic writes**: main process writes to `state.json.tmp`, renames to `state.json`
- **Persisted slice** strips runtime fields (`ptyId`, `pid`) and writes all agents as `status: "dead"`
- **Hydration**: on startup, loads state from disk and marks all agents dead (`ptyId: null`, `pid: null`)

### PTY Lifecycle

- `PtyManager` maintains `Map<id, PtyInstance>` in main process
- `create(cwd, webContents, command?)` spawns via node-pty, streams data over `pty:data:{id}` channel
- `destroy()` sends SIGHUP, then SIGKILL after 3s timeout
- `reattach(ptyId, webContents)` updates renderer reference + SIGWINCH to trigger TUI redraw
- Process exit sends `pty:exit:{id}` event → renderer updates agent status to dead
- `destroyAll()` called on `before-quit` for clean shutdown

### Session Management

- **New agent**: Pine generates UUID → spawns `claude --session-id <uuid>` → stores UUID in state
- **Resume agent**: spawns `claude --resume <sessionId>` when user clicks a dead agent
- No stdout parsing — Pine owns the session ID before the process starts

---

## Design Principles

- **Local-first.** Everything runs and stores locally. No accounts, no cloud, no telemetry.
- **Terminal-native.** Any CLI works. Claude Code gets first-class features (session resume), but Pine is a terminal workspace, not a Claude Code wrapper.
- **Workspace > IDE.** Pine organizes agents, not files. Your IDE is still your IDE.
- **Workspace stands alone.** Even without Moss, Pine should be useful as a session workspace.
