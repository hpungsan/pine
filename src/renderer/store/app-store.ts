import { create } from 'zustand'
import type { AppState, Agent, Group, PersistedState, BottomShell } from './types'

function findAgent(groups: Group[], agentId: string): { group: Group; agent: Agent } | null {
  for (const group of groups) {
    const agent = group.agents.find((a) => a.id === agentId)
    if (agent) return { group, agent }
  }
  return null
}

function getPersistedSlice(): PersistedState {
  const state = useAppStore.getState()
  return {
    groups: state.groups.map((g) => ({
      id: g.id,
      name: g.name,
      collapsed: g.collapsed,
      agents: g.agents.map((a) => ({
        id: a.id,
        name: a.name,
        sessionId: a.sessionId,
        cwd: a.cwd,
        status: 'dead' as const,
        createdAt: a.createdAt,
        lastActiveAt: a.lastActiveAt,
      })),
    })),
    activeAgentId: state.activeAgentId,
    theme: state.theme,
    fontSize: state.fontSize,
  }
}

let saveTimer: ReturnType<typeof setTimeout> | null = null

function debouncedSave() {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    window.api.state.save(getPersistedSlice())
  }, 500)
}

// Flush on close
window.addEventListener('beforeunload', () => {
  if (saveTimer) {
    clearTimeout(saveTimer)
    saveTimer = null
  }
  window.api.state.saveSync(getPersistedSlice())

  // Kill bottom shell PTYs + unsub their exit listeners
  const { bottomShells } = useAppStore.getState()
  for (const shell of bottomShells) {
    const unsub = exitUnsubs.get(shell.id)
    if (unsub) { unsub(); exitUnsubs.delete(shell.id) }
    window.api.pty.destroy(shell.ptyId)
  }
})

function nextShellName(shells: BottomShell[]): string {
  let max = 0
  for (const s of shells) {
    const m = s.name.match(/^Shell (\d+)$/)
    if (m) max = Math.max(max, parseInt(m[1], 10))
  }
  return `Shell ${max + 1}`
}

// Always --session-id: loads existing session if persisted, creates new if not.
// Handles the edge case where a user creates an agent but never sends a message —
// --resume would fail (no session file on disk), but --session-id creates a fresh one.
async function spawnClaude(sessionId: string, cwd: string): Promise<string> {
  return window.api.pty.create(cwd, ['claude', '--session-id', sessionId])
}

// Track onExit unsub functions so we can clean up listeners
const exitUnsubs = new Map<string, () => void>()

// In-flight guards to prevent double-spawn races
const spawningAgents = new Set<string>()
let spawningShell = false

function registerExitListener(ptyId: string, agentId: string, get: () => AppState, set: (s: Partial<AppState>) => void) {
  // Clean up any previous listener for this agent
  const prev = exitUnsubs.get(agentId)
  if (prev) prev()

  const unsub = window.api.pty.onExit(ptyId, () => {
    exitUnsubs.delete(agentId)
    const s = get()
    const groups = s.groups.map((g) => ({
      ...g,
      agents: g.agents.map((a) =>
        a.id === agentId ? { ...a, status: 'dead' as const, ptyId: null } : a
      ),
    }))
    set({ groups })
    debouncedSave()
  })
  exitUnsubs.set(agentId, unsub)
}

export const useAppStore = create<AppState>((set, get) => ({
  groups: [],
  activeAgentId: null,
  theme: 'dark',
  fontSize: 13,
  settingsOpen: false,
  confirmDialog: null,
  bottomPanelOpen: false,
  bottomShells: [],
  activeBottomShellId: null,

  showConfirmDialog: (dialog) => set({ confirmDialog: dialog }),
  dismissConfirmDialog: () => set({ confirmDialog: null }),

  // ── Theme ──
  setTheme: (theme) => {
    set({ theme })
    debouncedSave()
  },

  // ── Font ──
  setFontSize: (size) => {
    const clamped = Math.min(Math.max(size, 8), 32)
    set({ fontSize: clamped })
    debouncedSave()
  },
  zoomIn: () => {
    const { fontSize } = get()
    get().setFontSize(fontSize + 1)
  },
  zoomOut: () => {
    const { fontSize } = get()
    get().setFontSize(fontSize - 1)
  },
  zoomReset: () => {
    get().setFontSize(13)
  },

  // ── Settings ──
  toggleSettings: () => {
    set((state) => ({ settingsOpen: !state.settingsOpen }))
  },

  // ── Group actions ──
  addGroup: (name) => {
    const state = get()
    const group: Group = {
      id: crypto.randomUUID(),
      name,
      collapsed: false,
      agents: [],
    }
    set({ groups: [...state.groups, group] })
    debouncedSave()
  },

  removeGroup: (groupId) => {
    const state = get()
    const group = state.groups.find((g) => g.id === groupId)
    if (!group) return

    // Kill all alive agents and clean up listeners
    for (const agent of group.agents) {
      const unsub = exitUnsubs.get(agent.id)
      if (unsub) { unsub(); exitUnsubs.delete(agent.id) }
      if (agent.ptyId) window.api.pty.destroy(agent.ptyId)
    }

    const groups = state.groups.filter((g) => g.id !== groupId)
    const wasActive = group.agents.some((a) => a.id === state.activeAgentId)
    const activeAgentId = wasActive ? null : state.activeAgentId
    set({ groups, activeAgentId })
    debouncedSave()
  },

  renameGroup: (groupId, name) => {
    const state = get()
    const groups = state.groups.map((g) =>
      g.id === groupId ? { ...g, name } : g
    )
    set({ groups })
    debouncedSave()
  },

  toggleGroupCollapsed: (groupId) => {
    const state = get()
    const groups = state.groups.map((g) =>
      g.id === groupId ? { ...g, collapsed: !g.collapsed } : g
    )
    set({ groups })
    debouncedSave()
  },

  // ── Agent actions ──
  addAgent: async (groupId, name, cwd) => {
    const state = get()
    const sessionId = crypto.randomUUID()
    const agentId = crypto.randomUUID()
    const group = state.groups.find((g) => g.id === groupId)
    if (!group) return

    let ptyId: string
    try {
      ptyId = await spawnClaude(sessionId, cwd)
    } catch (err) {
      get().showConfirmDialog({
        title: 'Failed to start agent',
        message: `Could not launch claude. Make sure it is installed and in your PATH.\n\n${err instanceof Error ? err.message : String(err)}`,
        confirmLabel: 'OK',
        destructive: false,
        onConfirm: () => get().dismissConfirmDialog(),
      })
      return
    }

    // Register exit listener immediately — before any other await or tick
    registerExitListener(ptyId, agentId, get, set)

    const agent: Agent = {
      id: agentId,
      name,
      sessionId,
      cwd,
      status: 'alive',
      ptyId,
      createdAt: Date.now(),
      lastActiveAt: Date.now(),
    }

    const groups = state.groups.map((g) =>
      g.id === groupId ? { ...g, agents: [...g.agents, agent] } : g
    )
    set({ groups, activeAgentId: agentId })
    debouncedSave()
  },

  removeAgent: (agentId) => {
    const state = get()
    const found = findAgent(state.groups, agentId)
    if (!found) return

    // Clean up exit listener
    const unsub = exitUnsubs.get(agentId)
    if (unsub) { unsub(); exitUnsubs.delete(agentId) }

    if (found.agent.ptyId) window.api.pty.destroy(found.agent.ptyId)

    const groups = state.groups.map((g) => ({
      ...g,
      agents: g.agents.filter((a) => a.id !== agentId),
    }))

    let activeAgentId = state.activeAgentId
    if (activeAgentId === agentId) {
      // Switch to next available agent
      const allAgents = groups.flatMap((g) => g.agents)
      activeAgentId = allAgents.length > 0 ? allAgents[allAgents.length - 1].id : null
    }

    set({ groups, activeAgentId })
    debouncedSave()
  },

  renameAgent: (agentId, name) => {
    const state = get()
    const groups = state.groups.map((g) => ({
      ...g,
      agents: g.agents.map((a) =>
        a.id === agentId ? { ...a, name } : a
      ),
    }))
    set({ groups })
    debouncedSave()
  },

  resumeAgent: async (agentId) => {
    const state = get()
    const found = findAgent(state.groups, agentId)
    if (!found || found.agent.status === 'alive') return

    // In-flight guard: prevent double-spawn from rapid clicks
    if (spawningAgents.has(agentId)) return
    spawningAgents.add(agentId)

    let ptyId: string
    try {
      ptyId = await spawnClaude(found.agent.sessionId, found.agent.cwd)
    } catch (err) {
      spawningAgents.delete(agentId)
      get().showConfirmDialog({
        title: 'Failed to resume agent',
        message: `Could not launch claude. Make sure it is installed and in your PATH.\n\n${err instanceof Error ? err.message : String(err)}`,
        confirmLabel: 'OK',
        destructive: false,
        onConfirm: () => get().dismissConfirmDialog(),
      })
      return
    }
    spawningAgents.delete(agentId)

    // Register exit listener immediately — before any other await or tick
    registerExitListener(ptyId, agentId, get, set)

    const groups = state.groups.map((g) => ({
      ...g,
      agents: g.agents.map((a) =>
        a.id === agentId ? { ...a, status: 'alive' as const, ptyId, lastActiveAt: Date.now() } : a
      ),
    }))
    set({ groups, activeAgentId: agentId })
    debouncedSave()
  },

  setActiveAgent: (agentId) => {
    set({ activeAgentId: agentId, settingsOpen: false })
    if (agentId) {
      debouncedSave()
    }
  },

  closeTab: (agentId) => {
    const state = get()
    const found = findAgent(state.groups, agentId)
    if (!found || !found.agent.ptyId) return

    // Switch active agent if closing the active tab
    if (state.activeAgentId === agentId) {
      const aliveAgents = state.groups
        .flatMap((g) => g.agents)
        .filter((a) => a.ptyId && a.id !== agentId)
      set({ activeAgentId: aliveAgents.length > 0 ? aliveAgents[aliveAgents.length - 1].id : null })
    }

    // Kill PTY — exit listener marks agent as dead
    window.api.pty.destroy(found.agent.ptyId)
  },

  // ── Bottom panel ──
  toggleBottomPanel: () => {
    const state = get()
    if (state.bottomPanelOpen) {
      set({ bottomPanelOpen: false })
    } else {
      if (state.bottomShells.length === 0) {
        get().addBottomShell()
      } else {
        set({ bottomPanelOpen: true })
      }
    }
  },

  addBottomShell: async () => {
    if (spawningShell) return
    spawningShell = true

    let ptyId: string
    try {
      const homeDir = window.api.app.getHomeDir()
      ptyId = await window.api.pty.create(homeDir)
    } catch {
      spawningShell = false
      return
    }
    spawningShell = false

    const shell: BottomShell = {
      id: crypto.randomUUID(),
      name: nextShellName(get().bottomShells),
      ptyId,
    }

    // Auto-remove on natural exit (e.g., user types `exit`)
    const unsub = window.api.pty.onExit(ptyId, () => {
      exitUnsubs.delete(shell.id)
      const s = get()
      const remaining = s.bottomShells.filter((bs) => bs.id !== shell.id)
      if (remaining.length === 0) {
        set({ bottomShells: [], activeBottomShellId: null, bottomPanelOpen: false })
      } else {
        const activeId = s.activeBottomShellId === shell.id
          ? remaining[remaining.length - 1].id
          : s.activeBottomShellId
        set({ bottomShells: remaining, activeBottomShellId: activeId })
      }
    })
    exitUnsubs.set(shell.id, unsub)

    set((state) => ({
      bottomPanelOpen: true,
      bottomShells: [...state.bottomShells, shell],
      activeBottomShellId: shell.id,
    }))
  },

  removeBottomShell: (shellId) => {
    const state = get()
    const shell = state.bottomShells.find((s) => s.id === shellId)
    if (!shell) return

    // Unsub exit listener before destroying so it doesn't double-fire
    const unsub = exitUnsubs.get(shellId)
    if (unsub) { unsub(); exitUnsubs.delete(shellId) }

    window.api.pty.destroy(shell.ptyId)

    const remaining = state.bottomShells.filter((s) => s.id !== shellId)
    if (remaining.length === 0) {
      set({ bottomShells: [], activeBottomShellId: null, bottomPanelOpen: false })
    } else {
      const activeId = state.activeBottomShellId === shellId
        ? remaining[remaining.length - 1].id
        : state.activeBottomShellId
      set({ bottomShells: remaining, activeBottomShellId: activeId })
    }
  },

  setActiveBottomShell: (shellId) => {
    set({ activeBottomShellId: shellId })
  },

  // ── Persistence ──
  hydrateFromDisk: async () => {
    // Kill any PTYs still tracked by the main process map (e.g., HMR reload).
    // Note: this does not recover truly orphaned OS processes from a prior crash.
    const livePtys = await window.api.pty.list()
    for (const ptyId of livePtys) {
      window.api.pty.destroy(ptyId)
    }

    const data = await window.api.state.load() as PersistedState | null
    if (!data?.groups) return

    const groups: Group[] = data.groups.map((g) => ({
      ...g,
      agents: g.agents.map((a) => ({
        ...a,
        status: 'dead' as const,
        ptyId: null,
      })),
    }))

    set({ groups, activeAgentId: data.activeAgentId, theme: data.theme ?? 'dark', fontSize: data.fontSize ?? 13 })
  },

  persist: () => {
    debouncedSave()
  },
}))
