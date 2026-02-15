import { create } from 'zustand'
import type {
  AppState,
  Agent,
  Workspace,
  ProjectMeta,
  GlobalPersistedState,
  ProjectPersistedState,
  BottomShell,
} from './types'

function findAgent(workspaces: Workspace[], agentId: string): { workspace: Workspace; agent: Agent } | null {
  for (const ws of workspaces) {
    const agent = ws.agents.find((a) => a.id === agentId)
    if (agent) return { workspace: ws, agent }
  }
  return null
}

function getGlobalSlice(): GlobalPersistedState {
  const state = useAppStore.getState()
  return {
    activeProjectId: state.activeProjectId,
    projects: state.projects,
    theme: state.theme,
    fontSize: state.fontSize,
    uiScale: state.uiScale,
  }
}

function getProjectSlice(): ProjectPersistedState | null {
  const state = useAppStore.getState()
  if (!state.activeProjectId) return null
  return {
    id: state.activeProjectId,
    name: state.projectName ?? '',
    path: state.projectPath ?? '',
    remote: state.projectRemote,
    activeAgentId: state.activeAgentId,
    workspaces: state.workspaces.map((ws) => ({
      id: ws.id,
      name: ws.name,
      type: ws.type,
      branch: ws.branch,
      path: ws.path,
      collapsed: ws.collapsed,
      agents: ws.agents.map((a) => ({
        id: a.id,
        name: a.name,
        sessionId: a.sessionId,
        cwd: a.cwd,
        status: 'dead' as const,
        createdAt: a.createdAt,
        lastActiveAt: a.lastActiveAt,
      })),
    })),
  }
}

let saveTimer: ReturnType<typeof setTimeout> | null = null

function debouncedSave() {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    window.api.state.save(getGlobalSlice())
    const projectSlice = getProjectSlice()
    if (projectSlice) {
      window.api.project.save(projectSlice.id, projectSlice)
    }
  }, 500)
}

// Flush on close
window.addEventListener('beforeunload', () => {
  if (saveTimer) {
    clearTimeout(saveTimer)
    saveTimer = null
  }
  window.api.state.saveSync(getGlobalSlice())
  const projectSlice = getProjectSlice()
  if (projectSlice) {
    window.api.project.saveSync(projectSlice.id, projectSlice)
  }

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

// --session-id for new sessions, --resume for existing ones.
async function spawnClaude(sessionId: string, cwd: string, resume: boolean): Promise<string> {
  const flag = resume ? '--resume' : '--session-id'
  return window.api.pty.create(cwd, ['claude', flag, sessionId])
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
    const workspaces = s.workspaces.map((ws) => ({
      ...ws,
      agents: ws.agents.map((a) =>
        a.id === agentId ? { ...a, status: 'dead' as const, ptyId: null, attached: true } : a
      ),
    }))
    set({ workspaces })
    debouncedSave()
  })
  exitUnsubs.set(agentId, unsub)
}

function killProjectAgents(workspaces: Workspace[]) {
  for (const ws of workspaces) {
    for (const agent of ws.agents) {
      const unsub = exitUnsubs.get(agent.id)
      if (unsub) { unsub(); exitUnsubs.delete(agent.id) }
      if (agent.ptyId) window.api.pty.destroy(agent.ptyId)
    }
  }
}

export const useAppStore = create<AppState>((set, get) => ({
  // Global settings
  theme: 'dark',
  fontSize: 13,
  uiScale: 1.0,
  settingsOpen: false,
  confirmDialog: null,

  // Project management
  projects: [],
  activeProjectId: null,

  // Active project data
  projectName: null,
  projectPath: null,
  projectRemote: null,
  workspaces: [],
  activeAgentId: null,

  // Bottom panel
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
  setUiScale: (scale) => {
    const clamped = Math.round(Math.min(Math.max(scale, 0.8), 1.4) * 10) / 10
    set({ uiScale: clamped })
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

  // ── Project actions ──
  openProject: async (dirPath) => {
    const state = get()

    // Resolve git root if inside a repo
    const gitRoot = await window.api.git.getRoot(dirPath)
    const projectPath = gitRoot ?? dirPath

    // Check if project with same path already exists
    const existing = state.projects.find((p) => p.path === projectPath)
    if (existing) {
      await get().switchProject(existing.id)
      return
    }

    // Gather git info
    const isGit = await window.api.git.isRepo(projectPath)
    const branch = isGit ? await window.api.git.getBranch(projectPath) : ''
    const remote = isGit ? await window.api.git.getRemote(projectPath) : null

    const projectId = crypto.randomUUID()
    const projectName = projectPath.split('/').pop() || projectPath

    // Create default workspace
    const defaultWorkspace: Workspace = {
      id: crypto.randomUUID(),
      name: branch || 'default',
      type: 'base',
      branch,
      path: projectPath,
      collapsed: false,
      agents: [],
    }

    const meta: ProjectMeta = { id: projectId, name: projectName, path: projectPath }

    // Save current project before switching
    // Re-read state — projects/workspaces may have changed during awaits above
    const current = get()
    if (current.activeProjectId) {
      const currentSlice = getProjectSlice()
      if (currentSlice) {
        await window.api.project.save(currentSlice.id, currentSlice)
      }
      killProjectAgents(current.workspaces)
    }

    const projects = [...get().projects, meta]

    set({
      projects,
      activeProjectId: projectId,
      projectName,
      projectPath,
      projectRemote: remote,
      workspaces: [defaultWorkspace],
      activeAgentId: null,
    })

    // Save both global + project
    await window.api.state.save(getGlobalSlice())
    const projectSlice = getProjectSlice()
    if (projectSlice) {
      await window.api.project.save(projectId, projectSlice)
    }
  },

  switchProject: async (projectId) => {
    const state = get()
    if (state.activeProjectId === projectId) return

    // Save current project
    if (state.activeProjectId) {
      const currentSlice = getProjectSlice()
      if (currentSlice) {
        await window.api.project.save(currentSlice.id, currentSlice)
      }
      // Re-read after await — agents may have spawned during save
      killProjectAgents(get().workspaces)
    }

    // Load new project
    const data = await window.api.project.load(projectId) as ProjectPersistedState | null
    if (!data) return

    const workspaces: Workspace[] = data.workspaces.map((ws) => ({
      ...ws,
      agents: ws.agents.map((a) => ({
        ...a,
        status: 'dead' as const,
        ptyId: null,
        attached: true,
      })),
    }))

    set({
      activeProjectId: projectId,
      projectName: data.name,
      projectPath: data.path,
      projectRemote: data.remote,
      workspaces,
      activeAgentId: null,
    })

    debouncedSave()
  },

  removeProject: (projectId) => {
    const state = get()

    // Kill agents if removing active project
    if (state.activeProjectId === projectId) {
      killProjectAgents(state.workspaces)
    }

    const projects = state.projects.filter((p) => p.id !== projectId)

    if (state.activeProjectId === projectId) {
      set({
        projects,
        activeProjectId: null,
        projectName: null,
        projectPath: null,
        projectRemote: null,
        workspaces: [],
        activeAgentId: null,
      })
    } else {
      set({ projects })
    }

    // Delete project file from disk
    window.api.project.delete(projectId).catch(() => {})
    debouncedSave()
  },

  renameProject: async (projectId, name) => {
    const state = get()
    const projects = state.projects.map((p) =>
      p.id === projectId ? { ...p, name } : p
    )
    const updates: Partial<AppState> = { projects }
    if (state.activeProjectId === projectId) {
      updates.projectName = name
    }
    set(updates)
    debouncedSave()

    // Persist rename into the per-project file for non-active projects
    if (state.activeProjectId !== projectId) {
      const data = await window.api.project.load(projectId) as ProjectPersistedState | null
      if (data) {
        data.name = name
        await window.api.project.save(projectId, data)
      }
    }
  },

  refreshProjectGit: async () => {
    const state = get()
    if (!state.projectPath) return

    const isGit = await window.api.git.isRepo(state.projectPath)
    const remote = isGit ? await window.api.git.getRemote(state.projectPath) : null

    // Update branches on all base workspaces
    const workspaces = await Promise.all(
      state.workspaces.map(async (ws) => {
        if (ws.type === 'base') {
          const branch = isGit ? await window.api.git.getBranch(ws.path) : ''
          return { ...ws, branch }
        }
        return ws
      })
    )

    // Merge fresh workspace state with updated branches
    const freshWorkspaces = get().workspaces
    const branchMap = new Map(workspaces.map((ws) => [ws.id, ws.branch]))
    const merged = freshWorkspaces.map((ws) => {
      const updatedBranch = branchMap.get(ws.id)
      return updatedBranch !== undefined ? { ...ws, branch: updatedBranch } : ws
    })
    set({ projectRemote: remote, workspaces: merged })
    debouncedSave()
  },

  // ── Workspace actions ──
  addWorkspace: async (name) => {
    const state = get()
    if (!state.projectPath) return

    const isGit = await window.api.git.isRepo(state.projectPath)
    const branch = isGit ? await window.api.git.getBranch(state.projectPath) : ''

    const workspace: Workspace = {
      id: crypto.randomUUID(),
      name,
      type: 'base',
      branch,
      path: state.projectPath,
      collapsed: false,
      agents: [],
    }
    set({ workspaces: [...get().workspaces, workspace] })
    debouncedSave()
  },

  removeWorkspace: (workspaceId) => {
    const state = get()
    const ws = state.workspaces.find((w) => w.id === workspaceId)
    if (!ws) return

    // Kill all alive agents and clean up listeners
    for (const agent of ws.agents) {
      const unsub = exitUnsubs.get(agent.id)
      if (unsub) { unsub(); exitUnsubs.delete(agent.id) }
      if (agent.ptyId) window.api.pty.destroy(agent.ptyId)
    }

    const workspaces = state.workspaces.filter((w) => w.id !== workspaceId)
    const wasActive = ws.agents.some((a) => a.id === state.activeAgentId)
    const activeAgentId = wasActive ? null : state.activeAgentId
    set({ workspaces, activeAgentId })
    debouncedSave()
  },

  renameWorkspace: (workspaceId, name) => {
    const state = get()
    const workspaces = state.workspaces.map((w) =>
      w.id === workspaceId ? { ...w, name } : w
    )
    set({ workspaces })
    debouncedSave()
  },

  toggleWorkspaceCollapsed: (workspaceId) => {
    const state = get()
    const workspaces = state.workspaces.map((w) =>
      w.id === workspaceId ? { ...w, collapsed: !w.collapsed } : w
    )
    set({ workspaces })
    debouncedSave()
  },

  // ── Agent actions ──
  addAgent: async (workspaceId, name, cwd?) => {
    const state = get()
    const ws = state.workspaces.find((w) => w.id === workspaceId)
    if (!ws) return

    const sessionId = crypto.randomUUID()
    const agentId = crypto.randomUUID()
    const agentCwd = cwd ?? ws.path

    let ptyId: string
    try {
      ptyId = await spawnClaude(sessionId, agentCwd, false)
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

    // Register exit listener immediately
    registerExitListener(ptyId, agentId, get, set)

    const agent: Agent = {
      id: agentId,
      name,
      sessionId,
      cwd: cwd ?? null,
      status: 'alive',
      ptyId,
      attached: true,
      createdAt: Date.now(),
      lastActiveAt: Date.now(),
    }

    // Re-read state after await to avoid overwriting concurrent changes
    const workspaces = get().workspaces.map((w) =>
      w.id === workspaceId ? { ...w, agents: [...w.agents, agent] } : w
    )
    set({ workspaces, activeAgentId: agentId })
    debouncedSave()
  },

  removeAgent: (agentId, deleteSession) => {
    const state = get()
    const found = findAgent(state.workspaces, agentId)
    if (!found) return

    // Clean up exit listener
    const unsub = exitUnsubs.get(agentId)
    if (unsub) { unsub(); exitUnsubs.delete(agentId) }

    if (found.agent.ptyId) window.api.pty.destroy(found.agent.ptyId)

    // Delete session file if requested
    if (deleteSession) {
      const sessionPath = found.agent.cwd ?? found.workspace.path
      if (sessionPath) {
        window.api.app.deleteClaudeSession(sessionPath, found.agent.sessionId).catch(() => {})
      }
    }

    const workspaces = state.workspaces.map((ws) => ({
      ...ws,
      agents: ws.agents.filter((a) => a.id !== agentId),
    }))

    let activeAgentId = state.activeAgentId
    if (activeAgentId === agentId) {
      const allAgents = workspaces.flatMap((ws) => ws.agents)
      activeAgentId = allAgents.length > 0 ? allAgents[allAgents.length - 1].id : null
    }

    set({ workspaces, activeAgentId })
    debouncedSave()
  },

  renameAgent: (agentId, name) => {
    const state = get()
    const workspaces = state.workspaces.map((ws) => ({
      ...ws,
      agents: ws.agents.map((a) =>
        a.id === agentId ? { ...a, name } : a
      ),
    }))
    set({ workspaces })
    debouncedSave()
  },

  resumeAgent: async (agentId) => {
    const state = get()
    const found = findAgent(state.workspaces, agentId)
    if (!found || found.agent.status === 'alive') return

    // In-flight guard
    if (spawningAgents.has(agentId)) return
    spawningAgents.add(agentId)

    const agentCwd = found.agent.cwd ?? found.workspace.path
    const hasSession = await window.api.app.claudeSessionExists(agentCwd, found.agent.sessionId)
    let ptyId: string
    try {
      ptyId = await spawnClaude(found.agent.sessionId, agentCwd, hasSession)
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

    // Register exit listener immediately
    registerExitListener(ptyId, agentId, get, set)

    // Re-read state after await to avoid overwriting concurrent changes
    const workspaces = get().workspaces.map((ws) => ({
      ...ws,
      agents: ws.agents.map((a) =>
        a.id === agentId ? { ...a, status: 'alive' as const, ptyId, attached: true, lastActiveAt: Date.now() } : a
      ),
    }))
    set({ workspaces, activeAgentId: agentId })
    debouncedSave()
  },

  setActiveAgent: (agentId) => {
    set({ activeAgentId: agentId, settingsOpen: false })
    if (agentId) {
      debouncedSave()
    }
  },

  closeTab: (agentId) => {
    get().detachAgent(agentId)
  },

  detachAgent: (agentId) => {
    const state = get()
    const found = findAgent(state.workspaces, agentId)
    if (!found || !found.agent.ptyId || !found.agent.attached) return

    const workspaces = state.workspaces.map((ws) => ({
      ...ws,
      agents: ws.agents.map((a) =>
        a.id === agentId ? { ...a, attached: false } : a
      ),
    }))

    let activeAgentId = state.activeAgentId
    if (activeAgentId === agentId) {
      const next = workspaces
        .flatMap((ws) => ws.agents)
        .filter((a) => a.ptyId && a.attached && a.id !== agentId)
      activeAgentId = next.length > 0 ? next[next.length - 1].id : null
    }

    set({ workspaces, activeAgentId })
    debouncedSave()
  },

  reattachAgent: (agentId) => {
    const state = get()
    const found = findAgent(state.workspaces, agentId)
    if (!found || found.agent.status !== 'alive' || found.agent.attached) return

    const workspaces = state.workspaces.map((ws) => ({
      ...ws,
      agents: ws.agents.map((a) =>
        a.id === agentId ? { ...a, attached: true } : a
      ),
    }))
    set({ workspaces, activeAgentId: agentId, settingsOpen: false })
    debouncedSave()
  },

  importAgent: (workspaceId, name, sessionId) => {
    const state = get()
    const ws = state.workspaces.find((w) => w.id === workspaceId)
    if (!ws) return

    const agentId = crypto.randomUUID()
    const agent: Agent = {
      id: agentId,
      name,
      sessionId,
      cwd: null,
      status: 'dead',
      ptyId: null,
      attached: true,
      createdAt: Date.now(),
      lastActiveAt: Date.now(),
    }

    const workspaces = state.workspaces.map((w) =>
      w.id === workspaceId ? { ...w, agents: [...w.agents, agent] } : w
    )
    set({ workspaces, activeAgentId: agentId })
    debouncedSave()
  },

  stopAgent: (agentId) => {
    const state = get()
    const found = findAgent(state.workspaces, agentId)
    if (!found || !found.agent.ptyId) return
    // Detach first so tab disappears immediately
    if (found.agent.attached) get().detachAgent(agentId)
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
      const state = get()
      const shellCwd = state.projectPath ?? window.api.app.getHomeDir()
      ptyId = await window.api.pty.create(shellCwd)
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

    // Auto-remove on natural exit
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
    // Kill any PTYs still tracked by the main process map (e.g., HMR reload)
    const livePtys = await window.api.pty.list()
    for (const ptyId of livePtys) {
      window.api.pty.destroy(ptyId)
    }

    const globalData = await window.api.state.load() as GlobalPersistedState | null
    if (!globalData) return

    const theme = globalData.theme ?? 'dark'
    const fontSize = globalData.fontSize ?? 13
    const uiScale = globalData.uiScale ?? 1.0
    const projects = globalData.projects ?? []
    const activeProjectId = globalData.activeProjectId ?? null

    // Load active project if one exists
    if (activeProjectId) {
      const projectData = await window.api.project.load(activeProjectId) as ProjectPersistedState | null
      if (projectData) {
        const workspaces: Workspace[] = projectData.workspaces.map((ws) => ({
          ...ws,
          agents: ws.agents.map((a) => ({
            ...a,
            status: 'dead' as const,
            ptyId: null,
            attached: true,
          })),
        }))

        set({
          theme,
          fontSize,
          uiScale,
          projects,
          activeProjectId,
          projectName: projectData.name,
          projectPath: projectData.path,
          projectRemote: projectData.remote,
          workspaces,
          activeAgentId: null,
        })
        return
      }
    }

    set({ theme, fontSize, uiScale, projects, activeProjectId: null })
  },

  persist: () => {
    debouncedSave()
  },
}))
