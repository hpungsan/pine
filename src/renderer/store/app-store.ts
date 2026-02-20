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

import { userFacingError } from '../../shared/error-messages'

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
      branchIsNew: ws.branchIsNew,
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
async function spawnClaude(sessionId: string, cwd: string, resume: boolean, agentId: string): Promise<string> {
  const flag = resume ? '--resume' : '--session-id'
  return window.api.pty.create(cwd, ['claude', flag, sessionId], { PINE_AGENT_ID: agentId })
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
    clearNotified(agentId)
    const s = get()
    const workspaces = s.workspaces.map((ws) => ({
      ...ws,
      agents: ws.agents.map((a) =>
        a.id === agentId ? { ...a, status: 'dead' as const, ptyId: null, attached: true, activity: null } : a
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
      notifiedAgents.delete(agent.id)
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
  projectIsGit: false,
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

    // Prune stale worktree refs
    if (isGit) {
      window.api.git.pruneWorktrees(projectPath).catch(() => {})
    }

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
      projectIsGit: isGit,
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

    const isGit = await window.api.git.isRepo(data.path)

    const workspaces: Workspace[] = data.workspaces.map((ws) => ({
      ...ws,
      agents: ws.agents.map((a) => ({
        ...a,
        status: 'dead' as const,
        ptyId: null,
        attached: true,
        activity: null,
      })),
    }))

    set({
      activeProjectId: projectId,
      projectName: data.name,
      projectPath: data.path,
      projectRemote: data.remote,
      projectIsGit: isGit,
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
        projectIsGit: false,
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

    // Fetch merged branches once for all worktree workspaces (skip if none)
    const hasWorktrees = isGit && state.workspaces.some((ws) => ws.type === 'worktree')
    const mergedBranches = hasWorktrees
      ? new Set(await window.api.git.getMergedBranches(state.projectPath).catch(() => [] as string[]))
      : new Set<string>()

    // Update branches on all workspaces
    const workspaces = await Promise.all(
      state.workspaces.map(async (ws) => {
        if (ws.type === 'base') {
          const branch = isGit ? await window.api.git.getBranch(ws.path) : ''
          return { ...ws, branch }
        }
        if (ws.type === 'worktree') {
          // Check path existence first — if missing, skip all git ops on that path
          const pathExists = await window.api.pine.pathExists(ws.path)
          if (!pathExists) {
            return { ...ws, pathMissing: true, branchMissing: false, branchMerged: false }
          }

          const rawBranch = await window.api.git.getBranch(ws.path).catch(() => '')
          const currentBranch = rawBranch === 'HEAD' ? '' : rawBranch
          const effectiveBranch = currentBranch || (ws.branch && ws.branch !== 'HEAD' ? ws.branch : '')

          // Check if branch has been merged into default
          const branchMerged = effectiveBranch ? mergedBranches.has(effectiveBranch) : false

          // If we're on a branch, trust it (and avoid incorrectly flagging an old stored branch).
          if (currentBranch) {
            return { ...ws, branch: currentBranch, branchMissing: false, pathMissing: false, branchMerged }
          }
          // Detached HEAD: check if the stored branch ref still exists (handles branch deletion).
          // Treat "HEAD" as "detached/unknown" rather than a branch name.
          const storedBranch = ws.branch && ws.branch !== 'HEAD' ? ws.branch : ''
          const branchMissing = storedBranch
            ? !(await window.api.git.branchExists(state.projectPath!, storedBranch))
            : false
          return {
            ...ws,
            branch: storedBranch || rawBranch,
            branchMissing,
            pathMissing: false,
            branchMerged,
          }
        }
        return ws
      })
    )

    // Merge fresh workspace state with updated data
    const freshWorkspaces = get().workspaces
    const updateMap = new Map(workspaces.map((ws) => [ws.id, { branch: ws.branch, branchMissing: ws.branchMissing, pathMissing: ws.pathMissing, branchMerged: ws.branchMerged }]))
    const merged = freshWorkspaces.map((ws) => {
      const update = updateMap.get(ws.id)
      return update !== undefined ? { ...ws, ...update } : ws
    })

    // Base workspace guard: warn if branch changed while agents are alive
    for (const ws of merged) {
      if (ws.type !== 'base') continue
      const prev = freshWorkspaces.find((w) => w.id === ws.id)
      if (!prev || prev.branch === ws.branch || !prev.branch) continue
      const hasAlive = ws.agents.some((a) => a.status === 'alive')
      if (hasAlive) {
        get().showConfirmDialog({
          title: 'Branch Changed',
          message: `Workspace "${ws.name}" switched from "${prev.branch}" to "${ws.branch}" while agents are running. Agents may be operating on unexpected code.`,
          confirmLabel: 'OK',
          destructive: false,
          onConfirm: () => get().dismissConfirmDialog(),
        })
        break
      }
    }

    set({ projectRemote: remote, projectIsGit: isGit, workspaces: merged })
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

  addWorktree: async (name, branch, newBranch) => {
    const state = get()
    if (!state.projectPath) return false

    let worktreePath: string
    try {
      worktreePath = await window.api.git.createWorktree(state.projectPath, name, branch, newBranch)
    } catch (err) {
      get().showConfirmDialog({
        title: 'Failed to create worktree',
        message: userFacingError(err instanceof Error ? err.message : String(err)),
        confirmLabel: 'OK',
        destructive: false,
        onConfirm: () => get().dismissConfirmDialog(),
      })
      return false
    }

    const actualBranch = await window.api.git.getBranch(worktreePath).catch(() => branch)

    const workspace: Workspace = {
      id: crypto.randomUUID(),
      name,
      type: 'worktree',
      branch: actualBranch,
      path: worktreePath,
      collapsed: false,
      agents: [],
      branchIsNew: newBranch,
    }
    set({ workspaces: [...get().workspaces, workspace] })
    debouncedSave()
    return true
  },

  removeWorkspace: async (workspaceId, removeFromDisk) => {
    const state = get()
    const ws = state.workspaces.find((w) => w.id === workspaceId)
    if (!ws) return

    // Kill all alive agents and clean up listeners
    for (const agent of ws.agents) {
      const unsub = exitUnsubs.get(agent.id)
      if (unsub) { unsub(); exitUnsubs.delete(agent.id) }
      if (agent.ptyId) window.api.pty.destroy(agent.ptyId)
      notifiedAgents.delete(agent.id)
    }

    const doRemoveFromState = () => {
      const workspaces = get().workspaces.filter((w) => w.id !== workspaceId)
      const wasActive = ws.agents.some((a) => a.id === get().activeAgentId)
      const activeAgentId = wasActive ? null : get().activeAgentId
      set({ workspaces, activeAgentId })
      debouncedSave()
    }

    // Clean up worktree directory + sessions
    if (removeFromDisk && ws.type === 'worktree' && state.projectPath) {
      // Helper: delete CC sessions for all agents in this workspace
      const deleteSessions = () => {
        for (const agent of ws.agents) {
          const sessionPath = agent.cwd ?? ws.path
          window.api.app.deleteClaudeSession(sessionPath, agent.sessionId).catch(() => {})
        }
      }

      // Only clean up the branch if Pine created it (not an existing user branch)
      const branchToClean = ws.branchIsNew ? (ws.branch || undefined) : undefined

      // If the directory is already gone, skip git worktree remove (it would fail)
      // but still prune the stale entry and clean up the branch ref.
      if (ws.pathMissing) {
        await window.api.git.pruneWorktrees(state.projectPath).catch(() => {})
        if (branchToClean) {
          await window.api.git.deleteBranch(state.projectPath, branchToClean).catch(() => {})
        }
        deleteSessions()
        doRemoveFromState()
        return
      }

      try {
        await window.api.git.removeWorktree(state.projectPath, ws.path, branchToClean)
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        if (msg.includes('WORKTREE_DIRTY')) {
          get().showConfirmDialog({
            title: 'Uncommitted Changes',
            message: `Workspace "${ws.name}" has uncommitted changes that will be lost. Delete anyway?`,
            confirmLabel: 'Force Delete',
            destructive: true,
            onConfirm: () => {
              get().dismissConfirmDialog()
              window.api.git.removeWorktree(state.projectPath!, ws.path, branchToClean, true)
                .then(() => { deleteSessions(); doRemoveFromState() })
                .catch((e) => {
                  const emsg = e instanceof Error ? e.message : String(e)
                  get().showConfirmDialog({
                    title: 'Failed to remove worktree',
                    message: userFacingError(emsg),
                    confirmLabel: 'OK',
                    destructive: false,
                    onConfirm: () => get().dismissConfirmDialog(),
                  })
                })
            },
          })
          return
        }
        console.warn('Failed to remove worktree:', err)
        get().showConfirmDialog({
          title: 'Failed to remove worktree',
          message: userFacingError(msg),
          confirmLabel: 'OK',
          destructive: false,
          onConfirm: () => get().dismissConfirmDialog(),
        })
        return
      }

      // Sessions deleted only after successful (non-dirty) removal
      deleteSessions()
    }

    doRemoveFromState()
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

    if (ws.pathMissing) {
      get().showConfirmDialog({
        title: 'Directory Missing',
        message: `The workspace directory no longer exists on disk:\n${ws.path}\n\nRemove this workspace to clean up.`,
        confirmLabel: 'Remove Workspace',
        destructive: true,
        onConfirm: () => { get().removeWorkspace(workspaceId, true); get().dismissConfirmDialog() },
      })
      return
    }

    const sessionId = crypto.randomUUID()
    const agentId = crypto.randomUUID()
    const agentCwd = cwd ?? ws.path

    // Ensure Claude Code hooks are configured for the agent's working directory
    // (worktrees are separate projects from CC's perspective).
    await window.api.pine.ensureHooks(agentCwd).catch(() => {})

    let ptyId: string
    try {
      ptyId = await spawnClaude(sessionId, agentCwd, false, agentId)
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
      activity: null,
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
    notifiedAgents.delete(agentId)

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

    if (found.workspace.pathMissing) {
      get().showConfirmDialog({
        title: 'Directory Missing',
        message: `The workspace directory no longer exists on disk:\n${found.workspace.path}\n\nRemove this workspace to clean up.`,
        confirmLabel: 'Remove Workspace',
        destructive: true,
        onConfirm: () => { get().removeWorkspace(found.workspace.id, true); get().dismissConfirmDialog() },
      })
      return
    }

    // In-flight guard
    if (spawningAgents.has(agentId)) return
    spawningAgents.add(agentId)

    const agentCwd = found.agent.cwd ?? found.workspace.path

    // Ensure Claude Code hooks are configured for the agent's working directory
    // (worktrees are separate projects from CC's perspective).
    await window.api.pine.ensureHooks(agentCwd).catch(() => {})

    // Clear stale activity marker from a previous hard-stop/crash so the
    // agent doesn't falsely show as "running" before any work begins.
    await window.api.pine.clearActivity(agentId).catch(() => {})

    const hasSession = await window.api.app.claudeSessionExists(agentCwd, found.agent.sessionId)
    let ptyId: string
    try {
      ptyId = await spawnClaude(found.agent.sessionId, agentCwd, hasSession, agentId)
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

    // Clear any stale notification from a previous lifecycle
    clearNotified(agentId)

    // Re-read state after await to avoid overwriting concurrent changes
    const workspaces = get().workspaces.map((ws) => ({
      ...ws,
      agents: ws.agents.map((a) =>
        a.id === agentId ? { ...a, status: 'alive' as const, ptyId, attached: true, activity: null, lastActiveAt: Date.now() } : a
      ),
    }))
    set({ workspaces, activeAgentId: agentId })
    debouncedSave()
  },

  setActiveAgent: (agentId) => {
    if (agentId) clearNotified(agentId)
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

    clearNotified(agentId)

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
      activity: null,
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
    const unsub = window.api.pty.onExit(ptyId, (exitCode) => {
      console.warn(`[bottom-shell] pty exited: ptyId=${ptyId} shellId=${shell.id} name=${shell.name} exitCode=${exitCode}`)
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
            activity: null,
          })),
        }))

        // Prune stale worktree refs + check git status
        const isGit = projectData.path ? await window.api.git.isRepo(projectData.path) : false
        if (isGit && projectData.path) {
          window.api.git.pruneWorktrees(projectData.path).catch(() => {})
        }

        set({
          theme,
          fontSize,
          uiScale,
          projects,
          activeProjectId,
          projectName: projectData.name,
          projectPath: projectData.path,
          projectRemote: projectData.remote,
          projectIsGit: isGit,
          workspaces,
          activeAgentId: null,
        })

        // Trigger health detection (pathMissing, branchMerged) on startup
        get().refreshProjectGit().catch(() => {})
        return
      }
    }

    set({ theme, fontSize, uiScale, projects, activeProjectId: null })
  },

  persist: () => {
    debouncedSave()
  },
}))

// ── Agent status IPC listeners ──
// Store unsub functions so HMR can clean up before re-registering
const ipcUnsubs: Array<() => void> = []
if ((import.meta as any).hot) {
  (import.meta as any).hot.dispose(() => {
    for (const unsub of ipcUnsubs) unsub()
    ipcUnsubs.length = 0
  })
}

const notifiedAgents = new Set<string>()

export function isRecentlyNotified(agentId: string): boolean {
  return notifiedAgents.has(agentId)
}

function clearNotified(agentId: string): void {
  notifiedAgents.delete(agentId)
}

ipcUnsubs.push(window.api.pine.onActivityUpdate((activeIds) => {
  const state = useAppStore.getState()
  const activeSet = new Set(activeIds)
  let dirty = false
  const workspaces = state.workspaces.map((ws) => {
    let wsDirty = false
    const agents = ws.agents.map((a) => {
      if (a.status !== 'alive' || !a.ptyId) return a
      const activity = activeSet.has(a.id) ? 'running' as const : 'idle' as const
      if (a.activity === activity) return a
      wsDirty = true
      return { ...a, activity }
    })
    if (!wsDirty) return ws
    dirty = true
    return { ...ws, agents }
  })
  if (dirty) useAppStore.setState({ workspaces })
}))

ipcUnsubs.push(window.api.pine.onAgentNotify((agentId) => {
  const state = useAppStore.getState()
  // Guard: only process for alive agents
  const found = state.workspaces.some((ws) =>
    ws.agents.some((a) => a.id === agentId && a.status === 'alive')
  )
  if (!found) return
  const workspaces = state.workspaces.map((ws) => {
    const hasAgent = ws.agents.some((a) => a.id === agentId)
    if (!hasAgent) return ws
    return {
      ...ws,
      agents: ws.agents.map((a) =>
        a.id === agentId ? { ...a, activity: 'idle' as const } : a
      ),
    }
  })
  useAppStore.setState({ workspaces })

  // Only mark as needing attention if the user isn't already looking at this agent.
  // If they are, the dot already shows solid green and there's nothing to persist.
  if (useAppStore.getState().activeAgentId !== agentId) {
    notifiedAgents.add(agentId)
  }
}))
