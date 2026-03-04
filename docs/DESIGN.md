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
- **Clone Repository**: Paste a git URL (HTTPS, SSH, or SSH with port), pick a parent directory via native picker, clone, auto-open as project. URL validated via `looksLikeGitUrl()`, repo name derived via `repoNameFromUrl()`. Available in project dropdown and empty state.
- **Clone from GitHub**: Browse your own GitHub repos (via `gh` CLI), filter by name/description, pick one, pick parent directory, clone via SSH URL, auto-open. Only shown when `gh` is installed and authenticated. Repos listed via `gh repo list --json --limit 100`.
- **Project Switcher**: Dropdown in sidebar header. Switch between projects, open new ones, clone repos, remove existing ones.
- **Per-project storage**: Each project's state (workspaces, agents) is stored in `~/.pine/projects/<id>.json`. Global state (project list, theme, font size) stays in `~/.pine/state.json`.

### Workspaces

Agents are organized into **Workspaces** within a project. Workspaces replace the old "Group" concept.

- Each workspace has a type: `base` or `worktree`
- **Base** workspaces use the project's root path as their working directory. Branch floats with git (reflects whatever branch is checked out).
- **Worktree** workspaces get their own directory on disk via `git worktree add`, placed as `{parentDir}/{repoName}-ws-{sanitizedName}`. Branch is locked to the worktree's branch. Agents in a worktree get separate Claude Code session namespaces automatically (because `workspace.path` differs).
- **Creating a worktree**: User picks "Worktree" type in New Workspace dialog, then chooses "New" (create a new branch off default) or "Existing" (checkout an existing branch via dropdown). "New" rejects if a branch with that name already exists locally (`BRANCH_ALREADY_EXISTS`). The existing-branch dropdown lists local branches plus remote-tracking branches (remote prefix stripped, e.g. `origin/foo` → `foo`); if the selected branch exists only on a remote, Pine creates a local tracking branch before running `git worktree add`. If the worktree directory already exists as a registered git worktree (e.g., previously removed from Pine but kept on disk), it's reused. `.env` files are copied from the repo root to the worktree. Dialog shows "Creating..." loading state during the async operation.
- **Deleting a worktree**: "Remove Workspace" dialog with an "Also delete worktree directory and session data from disk" checkbox (unchecked by default). When checked, tries `git worktree remove` without `--force` first. If the worktree has uncommitted changes, shows a second confirmation ("Uncommitted Changes — delete anyway?"); force-removes only after explicit user confirmation. Claude Code session files for agents in the workspace are deleted only after successful worktree removal. Local branch cleanup (`git branch -d`) is performed only when Pine created the branch (not when the user selected an existing branch). When `pathMissing` is true (directory already deleted externally), `git worktree remove` is skipped entirely — sessions are deleted and state is cleaned up directly.
- **Stale worktree pruning**: `git worktree prune` runs on project open/hydration.
- **Branch missing indicator**: If a worktree is in detached HEAD and its stored branch no longer exists in `refs/heads/`, an amber `!` appears in the sidebar.
- **Worktree health detection**: Two additional health checks run during `refreshProjectGit` (10s poll + window focus + startup hydration):
  - **Path missing** (`pathMissing`): Checks if the worktree directory exists on disk via `fs.access`. When missing: workspace name shown in strikethrough + red, agent list dimmed/disabled, "New agent" button hidden, clicking an agent shows a dialog offering to remove the workspace. `removeWorkspace` with "delete from disk" skips `git worktree remove` (directory already gone).
  - **Branch merged** (`branchMerged`): Compares workspace branch against `git branch --merged <default>`. When merged: green "merged" badge shown in workspace header and expanded branch row. Purely informational — no blocking. Both flags are runtime-only (excluded from persistence via `getProjectSlice()`).
- **Git refresh**: Branch changes detected instantly via `fs.watch` on the resolved HEAD file (supports both normal repos and worktree directories opened as projects). `.git/worktrees/` watched recursively with HEAD-only filename filtering. Falls back to 10s polling while focused + refresh on window focus for edge cases where `fs.watch` misses events.
- Workspaces track and display the current git branch
- Collapsible in the sidebar. Worktree workspaces show a `wt` badge.

### Agents (Tabs)

- Each agent is an embedded terminal running a Claude Code session
- Tied to a session ID (supports `claude --session-id <id>`)
- User can name agents (display name, doesn't affect the session)
- CWD defaults to workspace path (no per-agent override yet)
- **New Agent** dialog has two modes: **Create** (generates a UUID, spawns `claude --session-id <uuid>`) and **Import** (paste a session ID or pick from a list of existing sessions on disk)
- **Import mode** lists session files found in `~/.claude/projects/<encoded>/` for the workspace's project path. Each row shows truncated session ID, relative timestamp, first user message preview, and a "preview" link (`time · preview`). Sessions already in the project are shown dimmed with an "in project" badge. Users can also paste a UUID directly with live validation.
- **Session preview**: Clicking "preview" on a session row opens a side panel next to the dialog showing the conversation (user/assistant messages extracted from the first 512KB of the JSONL file, with tool-use/tool-result turns filtered out). Escape closes the preview panel first, then the dialog. Preview fetches via `app:preview-claude-session` IPC channel.
- Imported agents are created as `status: 'dead'` with no PTY. Clicking them later triggers the normal resume flow (`--resume`)
- Status: **alive** (process running) or **dead** (process exited)
- Attached state: **attached** (visible in tab bar) or **detached** (running in background, no tab). `attached` is runtime-only, not persisted — all agents start as attached on load.
- **Attached** agents appear in the tab bar. Closing a tab **detaches** the agent (hides tab, PTY keeps running) rather than killing it.
- **Detached** agents show a status dot in the sidebar based on state (running = cyan + spinning ring, needs attention = amber + pulsing ring, idle = grey). Clicking reattaches them to the tab bar.
- **Agent overflow menu** (⋮) in the sidebar provides: Rename, Stop Agent (kills PTY), Remove (deletes from Pine), Copy Session ID.
- "Stop" kills the PTY via `pty.destroy()`. "Remove" kills the PTY and deletes the agent from state entirely (with confirmation dialog). The dialog includes an "Also delete session data" checkbox (unchecked by default) that deletes the `.jsonl` session file from `~/.claude/projects/` when checked.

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
- **Terminal font size:** Terminal font size (8–32px, default 13). Adjustable via Settings stepper, `Cmd+=`/`Cmd+-`/`Cmd+0`, or View menu. Persisted across restarts. Applied to all terminals live.
- **UI font size:** Scales all non-terminal UI text (sidebar, tabs, dialogs, welcome text) via a `--ui-scale` CSS custom property that multiplies `--text-*` design tokens. Range 80%–140% in 10% steps, default 100%. Settings-only (no keyboard shortcut) — set-once preference. Terminal text is unaffected.
- Settings accessible from sidebar gear icon, appears as a tab

### Session Persistence

- App remembers all projects, workspaces, agents, session IDs, theme, font size, and UI scale across restarts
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
- **Visual indicators:** Status dots synced between sidebar and tab bar — solid green (active agent), cyan + spinning ring (running), amber + pulsing ring (needs attention / just finished), grey (idle), hidden (dead). Running and needs-attention use the same ring geometry (inset -2px, 1.5px border); running rotates, needs-attention pulses. "Needs attention" persists until the user activates that agent. Clickable git branch icon on workspaces (expands to show branch name). `WT` badge on worktree workspaces. Overflow menu (⋮) per agent. Worktree health: strikethrough + red name when directory missing (agents dimmed, new agent button hidden), green "merged" badge when branch merged into default.

### Data Model

```
GlobalPersistedState (state.json)
  ├── activeProjectId: string | null
  ├── projects: ProjectMeta[]   — { id, name, path }
  ├── theme: 'light' | 'dark'
  ├── fontSize: number
  └── uiScale: number           — UI text scale multiplier (0.8–1.4, default 1.0)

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
  ├── path: string              — project root (base) or worktree dir (worktree)
  ├── collapsed: boolean
  ├── branchMissing?: boolean   — worktree only: true when branch no longer exists
  ├── branchIsNew?: boolean     — worktree only: true when Pine created the branch (vs selecting existing)
  ├── pathMissing?: boolean     — worktree only: directory no longer exists on disk (runtime only)
  ├── branchMerged?: boolean    — worktree only: branch merged into default branch (runtime only)
  └── agents: Agent[]

Agent
  ├── id: string
  ├── name: string (user-set)
  ├── sessionId: string (claude code session ID)
  ├── cwd: string | null (reserved for future override; currently unused)
  ├── status: "alive" | "dead"
  ├── ptyId: string | null (runtime only, not persisted)
  ├── attached: boolean (runtime only, not persisted — defaults to true)
  ├── activity: "running" | "idle" | null (runtime only, not persisted — tracks CC hook signals)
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
- All agents are marked dead (and attached) on startup; `activeAgentId` is cleared (no agent highlighted). User clicks to resume via `--resume` (or `--session-id` if no session file exists yet)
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
├── hooks-manager.ts               namespaces: pty, state,   ├── hooks/useShortcuts.ts
├── status-watcher.ts              git, project, app,         └── components/
├── git-head-watcher.ts            menu, pine                     TabBar, Sidebar,
├── ipc.ts (handler registry)                                     AgentMenu, Terminal,
└── index.ts (app lifecycle,                                      BottomPanel, SettingsPanel...
     menu bar)
```

**IPC pattern:** Renderer calls `window.api.*` → preload uses `ipcRenderer.invoke()` / `.send()` → main process handlers in `ipc.ts` delegate to `PtyManager`, `GitService`, or `HooksManager`. High-frequency channels (PTY write/resize/destroy) use fire-and-forget `send()`; request-response channels (create, list, reattach, git ops) use `invoke()`. Status events (`pine:*`) flow from main → renderer via `webContents.send()`.

**Menu IPC:** Main process menu items send events to renderer via `webContents.send()`. Renderer listens via `window.api.menu.*` callbacks (e.g., `onToggleTerminal`, `onNewTerminal`).

### IPC Channels

```
PTY channels:
  pty:create          invoke    Spawn a PTY (returns ptyId)
  pty:write           send      Write data to PTY
  pty:resize          send      Resize PTY (cols, rows)
  pty:destroy         send      Kill PTY (SIGHUP → SIGKILL)
  pty:list            invoke    List all live PTY IDs
  pty:data:{id}       event     PTY stdout data (main → renderer)
  pty:exit:{id}       event     PTY process exited (main → renderer)

State channels:
  state:save          invoke    Async save global state to ~/.pine/state.json
  state:save-sync     sendSync  Sync save (used in beforeunload)
  state:load          invoke    Load global state from disk

Git channels:
  git:is-repo           invoke    Check if directory is inside a git repo
  git:get-root          invoke    Get git repo root (--show-toplevel)
  git:get-branch        invoke    Get current branch (--abbrev-ref HEAD)
  git:get-remote        invoke    Get origin remote URL
  git:get-branches      invoke    List local + remote branches (with fetch --prune)
  git:branch-exists     invoke    Check whether refs/heads/<branch> exists
  git:create-worktree   invoke    Create worktree directory (returns path)
  git:remove-worktree   invoke    Remove worktree directory + optional branch cleanup
  git:prune-worktrees   invoke    Prune stale worktree refs
  git:get-merged-branches invoke  List branches merged into the default branch
  git:delete-branch       invoke  Delete a local branch (-d, safe/no-force)

Project channels:
  project:save        invoke    Async save project to ~/.pine/projects/<id>.json
  project:save-sync   sendSync  Sync save (used in beforeunload)
  project:load        invoke    Load project from disk
  project:delete      invoke    Delete project file from disk

App channels:
  app:select-directory        invoke  Open native directory picker
  app:claude-session-exists   invoke  Check if Claude session file exists on disk
  app:delete-claude-session   invoke  Delete a Claude session file from disk (swallows ENOENT)
  app:list-claude-sessions    invoke  List session files for a project path (returns SessionInfo[])
  app:preview-claude-session  invoke  Read first 512KB of a session file, return user/assistant messages

Menu channels (main → renderer):
  menu:toggle-terminal  event   Toggle bottom panel
  menu:new-terminal     event   Create new bottom shell
  menu:zoom-in          event   Increase terminal font size
  menu:zoom-out         event   Decrease terminal font size
  menu:zoom-reset       event   Reset terminal font size to default

Pine status channels:
  pine:activity-update  event   Active agent IDs (main → renderer, polled)
  pine:agent-notify     event   Agent finished a turn (main → renderer)
  pine:ensure-hooks     invoke  Write CC hook config for a project path
  pine:clear-activity   invoke  Remove stale activity + notify markers for an agent
  pine:path-exists      invoke  Check if a path exists on disk (fs.access)

Git HEAD watching channels:
  pine:git-head-changed event   .git/HEAD changed (main → renderer, no payload)
  pine:watch-project    invoke  Start/stop watching a project path (renderer → main)
```

### State Persistence

- **Zustand store** with debounced save (500ms) on state changes — writes both global and project files
- **Sync flush** on `beforeunload` via `ipcRenderer.sendSync` → `writeFileSync` for both files
- **Atomic writes**: main process writes to `.tmp`, renames to final path
- **Global persisted slice** contains: project list, active project ID, theme, font size, UI scale
- **Project persisted slice** strips runtime fields (`ptyId`, `attached`, `activity`) and writes all agents as `status: "dead"`
- **Hydration**: on startup, kills any PTYs remaining in the main process map (HMR cleanup), loads global state, then loads active project if one exists, marks all agents dead, clears `activeAgentId`, then triggers `refreshProjectGit()` to populate health flags (`pathMissing`, `branchMerged`)
- **Theme**, **font size**, and **UI scale** are global; bottom shells are not persisted
- **UI scale** is applied via a `--ui-scale` CSS custom property on `:root`. The `--text-*` design tokens use `calc(Npx * var(--ui-scale))`. The CSS var is set from a Zustand subscriber in `index.tsx` (same pattern as theme).

### Git Service

Service in main process. Shells out to `git` via `execFile`:

**Read-only:**
- `isRepo(cwd)` — `git rev-parse --is-inside-work-tree`
- `getRoot(cwd)` — `git rev-parse --show-toplevel`
- `getCurrentBranch(cwd)` — `git rev-parse --abbrev-ref HEAD`
- `getRemoteUrl(cwd)` — `git remote get-url origin`
- `getBranches(repoPath)` — lists local + remote branches (runs `git fetch --prune` first)
- `getDefaultBranch(repoPath)` — auto-detects main/master via `origin/HEAD`
- `branchExists(repoPath, branch)` — checks `refs/heads/<branch>`
- `getMergedBranches(repoPath)` — `git branch --merged <default>`, returns local branch names merged into the default branch

**Worktree operations:**
- `createWorktree(repoPath, name, branch, newBranch)` — creates worktree directory, copies `.env` files, returns path. Reuses existing registered worktrees (validates branch matches; throws if mismatch). Rejects new branches that already exist locally. For existing branches that only exist on a remote, creates a local tracking branch before `git worktree add`.
- `removeWorktree(repoPath, worktreePath, branch?, force?)` — removes worktree directory and optionally deletes local branch (`git branch -d`). Without `force`, fails with `WORKTREE_DIRTY` if worktree has uncommitted changes.
- `pruneWorktrees(repoPath)` — `git worktree prune`

**Exported utility functions** (tested in `__tests__/git-service.test.ts`):
- `sanitizeWorktreeName(name)` — lowercase, strip special chars, collapse dashes, max 80 chars
- `sanitizeBranchName(name)` — enforce git ref rules (no `..`, no control chars, no `.lock`)
- `friendlyGitError(err, fallback)` — extracts error codes from git stderr (`BRANCH_CHECKED_OUT`, `BRANCH_ALREADY_EXISTS`, `WORKTREE_PATH_EXISTS`, `WORKTREE_DIRTY`, etc.)

Renderer maps these internal error codes to user-facing messages before displaying them in dialogs.

Each read-only method: try/catch → return null/'' on failure. No error dialogs from main process.

### Git HEAD Watcher

`GitHeadWatcher` provides instant branch detection via `fs.watch`. The 10s poll + window-focus refresh remain as fallback.

- `resolveHeadPath(projectPath)` determines what to watch: for normal repos (`.git` is a directory) it returns `.git/HEAD`; for worktree directories opened as projects (`.git` is a file with `gitdir:` line) it resolves the actual HEAD path in the linked gitdir. This lets `watchProject()` work regardless of how the user opened the project.
- The watcher additionally watches `.git/worktrees/` recursively to catch branch changes in worktree workspaces. For normal repos this is `<projectPath>/.git/worktrees/`; for worktree-as-project, the common `.git` directory is resolved from the `gitdir:` pointer (walk up two levels from the linked gitdir). Events are filtered to `HEAD` filenames only — index, log, and other per-worktree file churn is ignored to avoid spurious refreshes.
- Renderer tells the watcher which project to watch via `pine:watch-project` IPC (driven by a Zustand subscription on `projectPath` + `projectIsGit`).
- On change, the watcher debounces (300ms) and sends a no-payload `pine:git-head-changed` event to the renderer, which calls `refreshProjectGit()`.
- On `rename` events (inode replaced during rebase/stash), the watcher re-establishes itself after 500ms to avoid going permanently silent.
- Errors silently swallowed — poll fallback covers. Watchers use `{ persistent: false }` to avoid keeping the process alive.
- `refreshProjectGit()` has no concurrency guard — overlapping calls (e.g. focus + HEAD change) are harmless since they converge to the same git state. Acceptable at typical workspace counts (1-5); revisit if workspace count grows significantly.
- Cleaned up on `before-quit` via `stopAll()`.

### PTY Lifecycle

- `PtyManager` maintains `Map<id, PtyInstance>` in main process
- `create(cwd, webContents, command?, extraEnv?)` spawns via node-pty, streams data over `pty:data:{id}` channel
- **Command allowlist:** The `pty:create` IPC handler rejects any command where `command[0]` is not `'claude'`. Only two patterns are permitted: `['claude', ...]` (agents) or no command (bottom shells, defaults to `$SHELL`).
- PTY env inherits `process.env` but strips `CLAUDECODE` to prevent false "nested sessions" detection when Pine is launched from within a Claude Code session. Agent PTYs receive `PINE_AGENT_ID` via `extraEnv` for hook-based status tracking.
- `destroy()` sends SIGHUP, then SIGKILL after 3s timeout
- Process exit sends `pty:exit:{id}` event → renderer updates agent status to dead (or removes bottom shell)
- `destroyAll()` called on `before-quit` — sends SIGKILL to all PTYs immediately (no grace period, since Electron is exiting)

### Session Management

- **New agent**: Pine generates UUID → spawns `claude --session-id <uuid>` → stores UUID in state
- **Import agent**: Creates agent with user-provided session ID, `status: 'dead'`, no PTY spawn. On click, normal resume flow handles it. The import dialog requires the session to exist on disk — UUIDs that don't match an existing `.jsonl` file are rejected with "Session not found on disk".
- **Resume agent**: checks if session file exists on disk (`~/.claude/projects/<encoded-path>/<sessionId>.jsonl`). If yes, spawns `claude --resume <sessionId>`. If no (agent was created but user never sent a message), spawns `claude --session-id <sessionId>` to start fresh.
  - **NOTE:** The encoded path (e.g., `-Users-foo-myproject`) is derived by mirroring Claude Code's internal project path encoding. This is a brittle coupling — if Claude Code changes its encoding scheme, the existence check silently returns false and falls back to `--session-id`, which then errors with "session ID already in use." See: https://github.com/anthropics/claude-code/issues/5524
  - The lookup uses `workspace.path` (= git root), not `agent.cwd`, because Claude Code resolves its project path to the git root regardless of launch CWD.
- **Session listing**: `app:list-claude-sessions` reads `.jsonl` files from `~/.claude/projects/<encoded>/`, filters to UUID-named files (skips subdirectories/subagent sessions), reads first 8KB of each file to extract the first user message, returns results sorted by mtime desc. Files with no user message (e.g., CC file-history-snapshot metadata) are excluded. CC-specific knowledge is contained entirely in `ipc.ts`.
- **Session preview**: `app:preview-claude-session` reads the first 512KB of a session file, extracts user/assistant message pairs (200 chars each, whitespace-normalized), skipping tool-use and tool-result turns. Returns `SessionMessage[]`. Used by the import dialog's side panel.
- **Import edge case**: If a user pastes a UUID from a different project, `claudeSessionExists()` checks the current project's encoded path only — returns false and the import dialog blocks the import. Switch to the correct workspace (project) to import that session ID.
- `--session-id` is for new sessions only (errors if session already exists). `--resume` loads an existing session.
- No stdout parsing — Pine owns the session ID before the process starts

### Agent Status Monitoring

Pine tracks real-time agent activity (running vs idle) without parsing terminal output, using Claude Code's project-local hooks system.

**Architecture:**
1. **Hook scripts** (`~/.pine/hooks/activity.sh`, `notify.sh`) — written by `HooksManager.ensureScripts()` on app startup. Scripts use `$PINE_AGENT_ID` (injected into agent PTY env) to write marker files to `/tmp/pine-activity/` and `/tmp/pine-notify/`.
2. **Hook configuration** — `HooksManager.ensureHooksConfigured(projectPath)` writes CC hook entries to `<projectPath>/.claude/settings.local.json`. Called before every agent spawn/resume, using the agent's actual CWD (not the project root) so worktree agents get correctly scoped config.
3. **Status watcher** (`StatusWatcher`) — polls `/tmp/pine-activity/` and `/tmp/pine-notify/` every 500ms from the main process. Sends `pine:activity-update` (active agent IDs) and `pine:agent-notify` (agent finished turn) events to the renderer.
4. **Renderer** — `onActivityUpdate` sets `agent.activity` to `'running'` or `'idle'`. `onAgentNotify` transitions the agent to `'idle'` and sets a persistent "needs attention" flag (tracked in a module-level `Set`) only if the agent is not already the active tab. Cleared when the user activates the agent's tab, reattaches, resumes, or the agent dies.

**Hook events:**
- `UserPromptSubmit` → `activity.sh` — touches `/tmp/pine-activity/$PINE_AGENT_ID` (marks agent as running)
- `Stop` / `Notification` → `notify.sh` — writes `/tmp/pine-notify/$PINE_AGENT_ID`, removes activity marker (marks agent as done)

**Settings merge:** `ensureHooksConfigured` reads existing `settings.local.json`, merges Pine hook entries (deduplicating by `.pine/hooks/` marker), and writes back. Preserves all non-Pine config (permissions, MCP servers, etc.). If the file exists but contains invalid JSON, Pine bails out without writing to avoid clobbering user data. The dedup filter strips individual Pine hooks from within entry objects — if a user combines their own hooks with Pine hooks in the same entry, only the Pine hooks are removed and the user's hooks are preserved.

**Status dots** (sidebar + tab bar, synced): solid green (active agent), cyan + spinning ring (running), amber + pulsing ring (needs attention — agent finished a task), grey (idle), hidden (dead). Running and needs-attention share the same ring geometry (inset -2px, 1.5px border) — running rotates, needs-attention pulses opacity. "Needs attention" is only set for background agents (not the currently active tab). Persists until the user activates the agent (via click or reattach). Cleared on agent death and on resume.

**Stale marker cleanup:** `StatusWatcher.cleanup()` removes all markers on app startup. Additionally, `resumeAgent` calls `pine:clear-activity` to remove stale markers for the specific agent before spawning the new PTY, handling the case where an agent was hard-stopped mid-session without firing CC's Stop hook.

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

## Testing

### Unit Tests

Unit tests run via `bun test`. Tests live in `__tests__/` directories next to their source modules: session-utils (path encoding, JSONL parsing), git-service integration (worktree CRUD, `getBranches` parsing, `branchExists`, `getMergedBranches`), hooks-manager (config merge, dedup, edge cases), and store actions (clamping, rename, collapse, import/remove/detach agent fallback). The CI workflow runs `tsc --noEmit` and `bun test` on every push and PR. `@types/bun` provides type declarations for `bun:test`.

**Test discovery:** `bunfig.toml` sets `root = "src"` to prevent `bun test` from picking up Playwright E2E specs under `e2e/`. Unit tests must live under `src/` (e.g., `src/main/__tests__/`). Test files placed outside `src/` will be silently skipped.

### E2E Tests

Playwright with `_electron` support launches the real built app and tests through DOM + Zustand store access. Tests live in `e2e/tests/` — 4 spec files with 8 smoke tests that cross IPC/filesystem/git boundaries:

- `dialog-flows.spec.ts` — DOM-driven dialog flows: NewAgentDialog (open → fill → create), NewWorkspaceDialog with worktree branch picker (open → worktree type → existing branch dropdown → select → create)
- `project-lifecycle.spec.ts` — Project open, persistence to disk, hydration across 2 Electron launches (reuses `stateDir`/`tmpDir` via `LaunchOpts`)
- `worktree.spec.ts` — Worktree create + clean remove, dirty-delete → ConfirmDialog → force-delete (verifies disk state)
- `ui-wiring.spec.ts` — ConfirmDialog via workspace delete + keyboard (Escape/Enter), settings theme toggle affects DOM, bottom panel shell lifecycle

**State isolation:** `PINE_STATE_DIR` and `PINE_TMP_DIR` env vars redirect all persistence and marker files to temp directories. Tests never touch `~/.pine/` or `/tmp/pine-*`. The window is hidden when `CI_TEST=1` is set.

**Store access:** When `CI_TEST=1`, the renderer exposes the Zustand store on `window.__store`. Test helpers use `page.evaluate()` to read state and invoke actions directly, bypassing native dialogs.

**Lifecycle:** Tests within a file run sequentially (`serial` mode) and share one Electron instance + accumulated state. `launchPine()` accepts optional `{ stateDir, tmpDir }` to reuse existing dirs across launches (used by the hydration test). Cleanup only deletes dirs that the launch created.

**Environment:** E2E tests require a GUI session — Electron Playwright launches a real window and cannot run headless. On Linux CI, use Xvfb (`xvfb-run bun run test:e2e`). On macOS CI, ensure the runner has a display (GitHub Actions macOS runners work by default). `ELECTRON_RUN_AS_NODE` is stripped automatically by `launchPine()` (breaks Playwright's Electron harness if set). `ELECTRON_DISABLE_GPU` is set automatically to avoid GPU crashes in CI.

**Run:** `bun run test:e2e` (builds first, then runs all tests). 5 Electron launches total, ~9s runtime.

---

## Design Principles

- **Local-first.** Everything runs and stores locally. No accounts, no cloud, no telemetry.
- **Terminal-native.** Any CLI works. Claude Code gets first-class features (session resume), but Pine is a terminal workspace, not a Claude Code wrapper.
- **Workspace > IDE.** Pine organizes agents, not files. Your IDE is still your IDE.
- **Workspace stands alone.** Even without Moss, Pine should be useful as a session workspace.

---

## Technical Notes

Accepted tradeoffs and known minor issues in the current implementation.

### Zustand subscriber runs on every state change

The `index.tsx` subscriber that syncs `data-theme` and `--ui-scale` to the DOM fires on every Zustand state update, even when those values haven't changed. The DOM writes are idempotent and extremely cheap (no layout triggered unless the value actually differs), so adding `subscribeWithSelector` middleware isn't worth the complexity.

### Sidebar has many Zustand subscriptions

`Sidebar.tsx` has ~24 separate `useAppStore()` calls — ~19 for action functions, ~5 for state. Each creates a subscription whose selector runs on every state update. However, action selectors always return the same stable function reference, so `Object.is` short-circuits and no re-render is triggered. The per-selector overhead is negligible at this scale.

### Inline ref callbacks on edit inputs

The inline `ref={(el) => { if (el) el.select() }}` on workspace/agent rename inputs creates a new function identity per render. In React 18+, this causes the callback to re-fire on external re-renders, potentially re-selecting text while the user is mid-edit. In practice this rarely manifests because the inputs use `defaultValue` (uncontrolled) and external re-renders during active editing are uncommon.

### StatusWatcher cleanup deletes all marker files

`StatusWatcher.cleanup()` removes all entries in `/tmp/pine-activity/` and `/tmp/pine-notify/` on startup. If multiple Pine instances run concurrently, one instance's cleanup can delete another's markers — causing a brief missed status update until the next hook fires. Acceptable for Pine's current single-instance scope.
