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
    ipc.ts               — IPC handler registry (PTY, state, git, project, pine)
    session-utils.ts     — Pure functions for session path encoding, JSONL parsing
    pty-manager.ts       — PTY spawn/write/resize/destroy/reattach
    git-service.ts       — Git operations (branch, remote, root, worktree CRUD)
    hooks-manager.ts     — CC hook script generation + project-local config
    status-watcher.ts    — Polls /tmp marker files for agent activity/notify
    git-head-watcher.ts  — fs.watch on HEAD files for instant branch detection (supports worktree-as-project)
  preload/
    index.ts             — contextBridge API (pty, state, git, project, app, menu, pine)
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
        NewWorkspaceDialog.tsx — Workspace name + type + branch picker (worktree)
      TabBar/
        TabBar.tsx       — Agent tabs + settings tab + close buttons
      Terminal/
        TerminalPanel.tsx — xterm.js + PTY bridge (shared by agents + shells)
      BottomPanel/
        BottomPanel.tsx  — Utility shell panel (mini tab bar + terminals)
e2e/                             — Playwright e2e tests (Electron)
  helpers/                       — launchPine(), temp git repos, store access, selectors
  tests/                         — 4 spec files: project-lifecycle, worktree, ui-wiring, dialog-flows
```

## Tech Stack

- **Electron** — Desktop framework
- **React** — Frontend UI
- **xterm.js v6** — Terminal emulation (with FitAddon + WebglAddon)
- **node-pty** — PTY management
- **Zustand** — State management
- **Allotment** — Split pane layout
- **JSON** — `~/.pine/state.json` (global) + `~/.pine/projects/<id>.json` (per-project)
- **Playwright** — E2E testing via `_electron` (launches real Electron app)
- **macOS first** — Cross-platform possible later via Electron

## Dev Commands

```
bun install && bun run rebuild   # First-time setup
bun run dev                      # Run in development
bun run build                    # Production build check
bun test                         # Run unit tests
bun run test:e2e                 # Build + run Playwright e2e tests
```

## Key Concepts

- **Project** — A repo or directory opened in Pine. Top-level container. Has git awareness (branch, remote URL) when inside a git repo. Non-git directories work in degraded mode.
- **Workspace** — A collapsible folder of agents within a project. Has a type: `base` (shares project root, branch floats with git) or `worktree` (own directory via `git worktree add`, branch locked). Tracks current git branch.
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
  ├── path: string              — project root (base) or worktree dir (worktree)
  ├── collapsed: boolean
  ├── branchMissing?: boolean   — worktree only: true when branch no longer exists
  ├── branchIsNew?: boolean     — worktree only: true when Pine created the branch
  ├── pathMissing?: boolean     — worktree only: directory no longer exists on disk (runtime only)
  ├── branchMerged?: boolean    — worktree only: branch merged into default branch (runtime only)
  └── agents: Agent[]

Agent
  ├── id, name
  ├── sessionId: string
  ├── cwd: string | null        — reserved for future override; currently unused
  ├── status: 'alive' | 'dead'
  ├── ptyId: string | null      — runtime only
  ├── attached: boolean          — runtime only, defaults true (tab visible vs background)
  ├── activity: 'running' | 'idle' | null — runtime only, driven by CC hooks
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
- Git awareness via `GitService` — shells out to `git` via `execFile`. Handles branch listing, worktree CRUD, and branch cleanup. Non-git directories allowed (degraded mode).
- Project switcher in sidebar header. Opening a directory auto-detects git root.
- Agent status tracked via CC hooks (activity.sh / notify.sh) + `/tmp` marker files polled by `StatusWatcher`. Hook config written to the agent's CWD (not project root) so worktree agents get their own `.claude/settings.local.json`. `PINE_AGENT_ID` injected into agent PTY env.
- Sidebar and tab bar status dots are synced and indicate agent state, with the currently active agent shown as solid green: running = cyan with spinning ring, needs attention = amber with pulsing ring, idle = grey static, dead = no dot. Running and needs-attention share the same ring geometry (inset -2px, 1.5px border) — running rotates, needs-attention pulses. "Needs attention" is set when an agent finishes a task (notify event) and persists until the user activates that agent.

## Current Phase

**Agent Status Monitoring** — Implemented. Real-time agent activity tracking via Claude Code hooks. `HooksManager` writes hook scripts to `~/.pine/hooks/` and configures `settings.local.json` per agent CWD. `StatusWatcher` polls `/tmp/pine-activity/` and `/tmp/pine-notify/` at 500ms. Status dots synced between sidebar and tab bar: active agent = solid green, running = cyan + spinning ring, needs attention = amber + pulsing ring (persists until activated), idle = grey, dead = hidden. Hooks use absolute paths and `exit 0` for robustness.

**Worktree Support** — Implemented. Create worktree workspaces with isolated directories and branches (`git worktree add`). Branch picker UI (new or existing branch). Rejects duplicate branch names on creation; reuses existing registered worktrees. Workspace removal is non-destructive by default (opt-in disk deletion via checkbox). Dirty worktree warning before force-delete. Auto-prune stale worktrees on project open. Branch-missing indicators. Auto-refresh git info on window focus with 10s polling.

**Instant Branch Detection** — Implemented. `GitHeadWatcher` uses `resolveHeadPath()` to watch the correct HEAD file via `fs.watch` — supports both normal repos (`.git/HEAD`) and worktree directories opened as projects (`.git` file with `gitdir:` pointer). Also watches `.git/worktrees/` recursively with HEAD-only filename filtering to avoid spurious refreshes from index/log churn. For worktree-as-project, resolves the common `.git` dir from the `gitdir:` pointer so sibling worktree workspaces also get instant updates. 300ms debounce, re-watch on rename events (rebase/stash), `{ persistent: false }`. Renderer subscribes to project path changes and keeps watcher in sync. 10s poll + window-focus refresh remain as fallback.

**Worktree Health Detection** — Implemented. Detects two health issues during `refreshProjectGit` (10s poll + window focus + startup): (1) `pathMissing` — worktree directory deleted externally, shown as strikethrough + red name, agents dimmed/disabled, new agent button hidden, clicking agents shows "Remove Workspace" dialog; (2) `branchMerged` — branch merged into default branch, shown as green "merged" badge, purely informational (no blocking). `removeWorkspace` skips `git worktree remove` when `pathMissing` to avoid errors. Both flags are runtime-only (excluded from persistence).

Read `docs/DESIGN.md` for full spec. Read `docs/BACKLOG.md` for deferred features.
