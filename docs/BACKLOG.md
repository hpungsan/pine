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

### Image Paste — Clipboard Image Data (v2)

V1 ships Finder-sourced images only: drag-and-drop from Finder, and Cmd+C/Cmd+V from Finder (file URLs on the pasteboard). V2 extends paste to handle raw image *data* on the clipboard.

**Sources not covered by v1:**
- macOS screenshots (Cmd+Shift+Ctrl+4) — image bytes on clipboard, no file path
- Images copied from browsers, Slack, Preview, etc. — same: bytes, not a path
- Screenshot tools (CleanShot, Shottr) when configured to copy image instead of save

**Approach:** When intercepting Cmd+V, if `clipboard.read('public.file-url')` is empty, fall back to `clipboard.readImage()`. If non-empty, write PNG bytes to `~/.pine/tmp/paste-<timestamp>.png` and inject that path into the PTY. Cleanup temp files on quit (or LRU cap the directory).

**Scope:** ~50-80 lines on top of v1 (IPC handler for image-write, paste handler fallback branch, temp dir cleanup hook).

**Decision:** Defer until users ask. V1 covers the Finder workflow; screenshot-paste is the next obvious gap.

### Workspace Persistence Toggle

Global setting (default: on). When off, Pine starts fresh — project list persists but workspaces and agents are not restored on launch. Each project gets an empty default workspace instead of loading saved state.

**Use case:** Users who prefer a clean slate each session. Claude Code sessions still exist in `~/.claude/` and can be resumed manually, but Pine doesn't auto-restore the workspace tree.

**Implementation:** Skip loading `workspaces`/`activeAgentId` from `ProjectPersistedState` during hydration when the flag is off. Create a fresh default workspace per project instead.

### Claude Data Cleanup

Settings action to purge Claude Code's local data directories. Two tiers:

- **Clear cache** (safe): `debug/`, `cache/`, `paste-cache/`, `file-history/`
- **Clear all session data** (destructive, confirmation required): `projects/`, `plans/`, `todos/`, `session-env/`, `tasks/`

**Use case:** Disk hygiene. Claude Code accumulates session data over time with no built-in cleanup. Users currently `rm -rf` these manually.

**Implementation:** IPC handler that shells out to `rm -rf` on selected `~/.claude/` subdirectories. Settings UI with a button that opens a confirmation dialog listing what will be deleted.

### File Tree Panel

Sidebar or split-pane file browser for navigating workspace files. Git status decorations (modified/staged/untracked), click-to-open-diff integration.

**Approach A — Native React tree (recommended):**
- [React Arborist](https://github.com/brimdata/react-arborist) — virtualized, unstyled, supports 10k+ nodes. We control rendering and style it with Pine's design tokens.
- Integrates directly with Pine state: click file → open diff, git decorations via `GitService`, keyboard nav matches Pine shortcuts.
- No external binary dependency.

**Approach B — Embedded TUI:**
- [Yazi](https://github.com/sxyazi/yazi) — Rust-based terminal file manager. Async I/O, image previews, plugin system (Lua), built-in git integration.
- Runs as a PTY process in an xterm.js panel, same as Claude Code.
- Full-featured but can't be styled to match Pine, harder to wire into Pine's state (file clicks don't naturally route to diff viewer), requires binary install.

**Decision:** Defer. Approach A is the better fit — native integration, consistent UI, no dependency. Approach B is an option if we want a power-user file manager toggle (configurable in settings).

### Diff Viewer

Inline diff viewing as a panel/tab type alongside terminals.

**Tool:** [@pierre/diffs](https://diffs.com/) — web-based diff rendering library built on Shiki. Split/unified views, inline annotations, word-level highlighting, syntax-aware.

- Renders in the DOM as a React component — no terminal needed.
- Pairs with the file tree: click a modified file → open Pierre diff panel.
- Annotation framework supports line comments, CI output, agent-generated notes.

**Decision:** Defer. Revisit alongside the file tree panel. The two features are complementary — file tree for navigation, Pierre for viewing changes.

### Git TUI (Lazygit)

Optional embedded [Lazygit](https://github.com/jesseduffield/lazygit) panel for interactive git operations: staging, rebasing, cherry-pick, commit graph.

- Runs as a PTY process in an xterm.js panel, toggled via settings.
- Handles complex git workflows that Pine's `GitService` doesn't cover (interactive rebase, line-level staging, bisect).
- Requires Lazygit binary installed on the system.

**Decision:** Defer. Optional power-user feature, configurable in settings. Pine's built-in git support covers workspace/branch management; Lazygit fills the gap for advanced git operations.

### xterm.js Destroy + Reconstruct

Tear down xterm instances for inactive agents to reclaim memory, reconstructing from serialized state on switch.

**Context:** Evaluated for Phase 1 terminal management. Rejected — complexity is high, fidelity loss is real (colors, cursor, alternate screen buffer), and memory benchmarks at 20 agents don't justify it.

**Decision:** Skip unless benchmarks prove memory is a problem. The attach/detach DOM approach handles renderer costs without this complexity.

---


## Considered & Deferred

### Cross-Platform Support

Electron supports macOS, Linux, and Windows, but Phase 1 targets macOS only. PTY semantics, signal handling (SIGHUP), and shell defaults differ across platforms.

**Decision:** macOS first. Revisit after Phase 1 ships. Electron + node-pty are cross-platform, but the main work would still be testing PTY behavior, shell integration, and packaging on each platform.
