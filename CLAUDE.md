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
  finn/
    artifacts/               — SQLite artifact store (types, store interface, sqlite impl, normalize, errors)
    engine/                  — Step execution harness (executor, run-writer, event-fold, idempotency, batch, semaphore)
    schemas/                 — Zod schemas (run-record, step-result, explorer-finding, dlq-entry)
    policies/                — TTL constants + storeArtifact wrapper
    renderers/               — Text renderers (data → markdown for LLM consumption)
e2e/                             — Playwright e2e tests (Electron)
  helpers/                       — launchPine(), temp git repos, store access, selectors
  tests/                         — 4 spec files: project-lifecycle, worktree, ui-wiring, dialog-flows
docs/finn/                       — Finn design docs (FINN.md, artifacts.md)
dev/finn/                        — Finn dev docs, gitignored (integration.md, BACKLOG.md, artifact-backlog.md)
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
- **bun:sqlite** — SQLite for Finn artifact store
- **Zod** — Schema validation for Finn structured outputs
- **macOS first** — Cross-platform possible later via Electron

## Dev Commands

```
bun install && bun run rebuild   # First-time setup
bun run dev                      # Run in development
bun run build                    # Production build check
bun test                         # Run unit tests
bun run test:e2e                 # Build + run Playwright e2e tests
bun run check:finn-boundary      # Verify src/finn/ has no Pine imports
bun run ok                       # All checks: finn-boundary + typecheck + test + build
```

## Key Concepts

- **Project** — A repo or directory opened in Pine. Top-level container. Has git awareness (branch, remote URL) when inside a git repo. Non-git directories work in degraded mode.
- **Workspace** — A collapsible folder of agents within a project. Has a type: `base` (shares project root, branch floats with git) or `worktree` (own directory via `git worktree add`, branch locked). Tracks current git branch.
- **Agent** — A named terminal session running Claude Code. Has a session ID (`--session-id` for new, `--resume` for existing). CWD defaults to workspace path.
- **Bottom Shell** — An ephemeral utility shell (not Claude Code). Not persisted. Opens in project directory.

## Finn — Orchestration Engine

`src/finn/` contains the deterministic orchestration engine (moved from standalone `finn/` repo). Pine provides the UI/control center; Finn provides the execution engine for automated workflows. Subagents execute via Agent SDK `query()` as headless CC subprocesses — not PTY, not MCP.

**Path alias:** `@finn/*` maps to `src/finn/*` (tsconfig + electron-vite). Finn code runs in the main process only.

**Key concepts:**
- **Artifacts** — Finn's internal durable state. Typed JSON with TTL, versioning, optimistic locking. Stored in SQLite via `SqliteArtifactStore`.
- **Steps** — First-class units of work with deps, timeout, retries. Engine handles topo-sort, parallel batches, crash recovery.
- **RunRecord** — Single source of truth for workflow execution. Tracks steps, events, status. Event-sourced (events are truth, status derived).
- **DLQ** — Dead letter queue for failed/blocked runs. Stores failure state for later resumption.
- **Workflows** — `plan` (fan-out explorers → fan-in → stitch), `feat` (design → impl → verify loops), `fix` (grouping + parallel/sequential). Not yet implemented.

**Core principle — Data is Truth, Text is View:**
```
data (typed JSON) → source of truth, code operates on this (sort, filter, dedupe)
text (markdown)   → derived view for LLM consumption via compose()
```

**Terminology:**

| Term | Meaning |
|------|---------|
| **Artifact** | Structured state for code. Has `kind`, `data`, optional `text`. Stored in SQLite. |
| **Workspace** | Artifact namespace with TTL default (`plan/`, `feat/`, `runs/`, `dlq/`). |
| **run_id** | Scopes artifacts to a single workflow execution. |
| **kind** | Artifact type (`explorer-finding`, `verifier-output`, `run-record`, `dlq-entry`). |
| **Step** | Unit of work in a workflow. Has deps, timeout, retries, `run()` function. |
| **StepRecord** | Per-step execution trace with append-only event log. |

**Finn guidelines:**
- Finn state is separate from Pine state (SQLite vs JSON files). No shared models.
- Subagents are SDK `query()` calls, not Pine PTY agents. Different execution path, different lifecycle.
- Artifacts store owns storage semantics. Finn owns meaning (schemas, policies, renderers).
- `src/finn/artifacts/` must not import from `workflows/`, `schemas/`, `policies/`, or `renderers/`.
- **Import boundary enforced:** `src/finn/` must not import from `main/`, `renderer/`, `preload/`, or `@shared`. Checked by `bun run check:finn-boundary` (runs in `ok`).

**Design docs (shipped):** `docs/finn/` — FINN.md (architecture), artifacts.md (store spec).

**Design docs (dev, gitignored):** `dev/finn/` — integration.md (Pine ↔ Finn bridge + Agent SDK), BACKLOG.md (future features), artifact-backlog.md (deferred storage features).

**External refs:**
- [Agent SDK - TypeScript](https://platform.claude.com/docs/en/agent-sdk/typescript.md) — API reference (`query()`, `Options`, message types)
- [Agent SDK - Subagents](https://platform.claude.com/docs/en/agent-sdk/subagents.md) — Subagent patterns (programmatic definition, tool restrictions, resuming)
- [MCP TypeScript SDK](https://modelcontextprotocol.io/docs/tools/typescript-sdk) — MCP server implementation (deferred, not needed for v1)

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

Finn State (SQLite via ArtifactStore — separate from Pine UI state)
  ├── Artifact                   — typed JSON + rendered text, TTL, optimistic locking
  │     ├── id (ULID), workspace, name, kind
  │     ├── data (JSON), text (markdown for LLMs)
  │     ├── run_id, phase, role, tags
  │     └── version, ttl_seconds, expires_at
  ├── RunRecord (artifact, workspace: "runs")
  │     ├── run_id, owner_id, status (RUNNING/OK/BLOCKED/FAILED)
  │     ├── workflow (plan/feat/fix), args, repo_hash, config
  │     └── steps: StepRecord[] — append-only event log per step
  └── DlqEntry (artifact, workspace: "dlq")
        └── workflow, failed_step, last_error, partial_results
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

Read `docs/DESIGN.md` for full spec. Read `docs/BACKLOG.md` for deferred features.
