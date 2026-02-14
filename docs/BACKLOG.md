# Pine Backlog

Features and enhancements deferred from the current phase.

---

## Candidates

### Scrollback Persistence

Serialize xterm.js scrollback to disk so terminal history survives app restarts (not just session resume). Currently scrollback lives in memory and is lost when xterm instances are destroyed.

**Use case:** User restarts Pine, switches to an agent, and expects to see prior terminal output without re-running anything.

**Considerations:**
- xterm.js `serialize` addon can export buffer state
- Storage cost: ~1-5KB per agent depending on scrollback depth
- Restore fidelity: colors and cursor state may not round-trip perfectly
- May be unnecessary if `claude --session-id` replays enough context on reconnect

**Decision:** Defer until users report it as a pain point. Session resume covers the primary use case.

### Agent Quick-Switcher

Cmd+K fuzzy-search palette for jumping to agents by name, similar to VS Code's Cmd+P.

**Use case:** With 10+ agents, clicking the sidebar is slow. Power users want keyboard-driven navigation.

**Complexity:** Low. Fuzzy match over agent names, focus the selected terminal.

**Decision:** Defer from Phase 1. Add in Phase 3 alongside other keyboard-driven navigation (Cmd+1-9, Cmd+Shift for groups).

### Agent Spawn CWD Picker

UI for selecting the working directory when creating a new agent, instead of always defaulting to a fixed directory.

**Use case:** User wants to spawn an agent in a specific repo without `cd`-ing after launch.

**Options:**
- Default to last-used directory
- Native OS directory picker dialog
- Text input with autocomplete

**Decision:** Defer. For Phase 1, default to the user's home directory or a configured default. Users can `cd` in the terminal.

### Image Paste Support

Allow users to paste or drag-and-drop images into agent terminals. Claude Code supports image file paths natively, but xterm.js has no built-in image paste handling.

**Approach:** Intercept Ctrl+V at the Electron/DOM level before xterm.js consumes it. Use Electron's `clipboard.readImage()` to detect image data, save to a temp file (`~/.pine/tmp/paste-<timestamp>.png`), and inject the file path into the PTY input buffer. Cleanup temp files on quit.

**Scope:** ~100-150 lines across 4-5 files (IPC handler for clipboard image read + save, paste interceptor in TerminalPanel, temp file cleanup).

**Limitation:** Claude Code expects the user to reference the image path in their message text. Injecting the path alone doesn't auto-attach it — user still types around it. Not as seamless as native terminal Ctrl+V which directly attaches to the current input.

**Decision:** Defer. Functional but not seamless. Revisit if Claude Code adds a programmatic image attachment mechanism.

### xterm.js Destroy + Reconstruct

Tear down xterm instances for inactive agents to reclaim memory, reconstructing from serialized state on switch.

**Context:** Evaluated for Phase 1 terminal management. Rejected — complexity is high, fidelity loss is real (colors, cursor, alternate screen buffer), and memory benchmarks at 20 agents don't justify it.

**Decision:** Skip unless benchmarks prove memory is a problem. The attach/detach DOM approach handles renderer costs without this complexity.

---

## Phase 2 — Orchestration

### Agent Roles

- Assign roles to agents (e.g., "backend", "testing", "design")
- Role maps to Moss `role` field for capsule scoping
- Shown in sidebar alongside agent name

### Status Detection

- Detect agent state from process signals (running, idle, exited)
- Show in sidebar with visual indicators

### Moss Integration

Moss provides structured context (capsules) that flow between agents. Capsules are distilled context snapshots with 6 required sections: Objective, Status, Decisions, Next actions, Key locations, Open questions.

Pine's data model maps directly to Moss's scoping:

```
Pine Workspace  →  Moss workspace   (capsule namespace)
Pine Agent      →  Moss role        (who stored it)
Pine Group      →  Moss run_id      (what project/feature)
```

#### Auto-Scoping

When Pine spawns an agent or triggers a capsule operation, it auto-sets Moss metadata:
- `workspace` = Pine workspace name
- `role` = agent's role
- `run_id` = agent's group name
- No manual metadata entry needed

#### Capsule Panel

Alongside the terminal, a side panel per agent showing its capsules:
- What context the agent has (fetched capsules)
- What it produced (stored capsules)
- Decisions made, open questions, key locations
- Updated as capsules are stored/fetched during the session

#### Handoff Flow

Select Agent A → click "Hand off" → Pine:
1. Stores a capsule with A's current context (`capsule_store` with auto-scoped metadata)
2. Target Agent B can fetch it (`capsule_fetch`) and has structured context — not raw chat dumps
3. The 6-section format ensures handoffs are always clean and complete

Capsules persist across restarts; `SendMessage` does not.

#### Workspace Capsule Browser

A searchable view across all capsules in the workspace:
- `capsule_list` by group (`run_id`), role, phase
- `capsule_search` with full-text search (FTS5, boolean queries)
- Click a capsule → read its content inline
- Filter by agent, group, phase, tags

#### Compose View

Select multiple agent capsules → Pine calls `capsule_compose`:
- Merge findings from parallel agents into one view
- Filter to specific sections (e.g., just Decisions + Open questions)
- Optionally store the composed result as a new capsule

#### Why Capsules Over SendMessage

| | SendMessage | Capsules |
|---|---|---|
| **Lifetime** | Dies with session | Survives restarts, `/clear`, days |
| **Structure** | Free text | 6 lint-enforced sections |
| **Discoverability** | Point-to-point only | Searchable, filterable, composable |
| **Quality** | None | Size limits + lint validation |

`SendMessage` is for transient coordination ("done", "need help"). Capsules are for context that should outlive the conversation — which is everything in a persistent workspace like Pine.

### Data Model Additions

```
Agent (extended)
  ├── role: string? (user-set, maps to Moss role)
  └── capsules: CapsuleRef[] (tracked capsules for this agent)

CapsuleRef
  ├── mossWorkspace: string
  ├── mossCapsule: string (capsule name)
  └── direction: "stored" | "fetched"

Workspace (extended)
  └── mossWorkspace: string (maps to Moss workspace for capsule scoping)

Group (extended)
  └── runId: string? (maps to Moss run_id for capsule scoping)
```

---

## Phase 3 — Intelligence

- Cross-agent context awareness (agents can discover what other agents are working on)
- Search across session histories and capsules
- Workflow templates (e.g., "spin up backend + frontend + test agents with predefined roles")
- Keyboard-driven navigation (Cmd+1-9 for agents, Cmd+Shift for groups)
- Session archiving and export

---

## Considered & Deferred

### Cross-Platform Support

Electron supports macOS, Linux, and Windows, but Phase 1 targets macOS only. PTY semantics, signal handling (SIGHUP), and shell defaults differ across platforms.

**Decision:** macOS first. Revisit after Phase 1 ships. Electron + node-pty are cross-platform, but the main work would still be testing PTY behavior, shell integration, and packaging on each platform.
