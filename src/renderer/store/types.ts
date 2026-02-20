// Global index entry (stored in state.json)
export interface ProjectMeta {
  id: string
  name: string
  path: string
}

// Replaces Group
export interface Workspace {
  id: string
  name: string
  type: 'base' | 'worktree'
  branch: string
  path: string
  collapsed: boolean
  agents: Agent[]
  branchMissing?: boolean  // worktree only: true when branch no longer exists
  branchIsNew?: boolean    // worktree only: true if Pine created the branch (vs selecting existing)
  pathMissing?: boolean    // worktree only: directory no longer exists on disk
  branchMerged?: boolean   // worktree only: branch has been merged into default branch
}

export interface Agent {
  id: string
  name: string
  sessionId: string
  cwd: string | null
  status: 'alive' | 'dead'
  ptyId: string | null
  attached: boolean
  activity: 'running' | 'idle' | null
  createdAt: number
  lastActiveAt: number
}

// Global persisted state (state.json)
export interface GlobalPersistedState {
  activeProjectId: string | null
  projects: ProjectMeta[]
  theme: 'light' | 'dark'
  fontSize: number
  uiScale: number
}

// Per-project persisted state (projects/<id>.json)
export interface ProjectPersistedState {
  id: string
  name: string
  path: string
  remote: string | null
  activeAgentId: string | null
  workspaces: Array<Omit<Workspace, 'agents'> & {
    agents: Array<Omit<Agent, 'ptyId' | 'attached' | 'activity'> & { status: 'dead' }>
  }>
}

export interface SessionInfo {
  sessionId: string
  lastModified: number
  sizeBytes: number
  firstMessage: string | null
}

export interface SessionMessage {
  role: 'user' | 'assistant'
  text: string
}

export interface BottomShell {
  id: string
  name: string
  ptyId: string
}

export interface ConfirmDialogCheckbox {
  label: string
  defaultChecked?: boolean
  onChange: (checked: boolean) => void
}

export interface ConfirmDialogState {
  title: string
  message: string
  confirmLabel: string
  destructive: boolean
  onConfirm: () => void
  checkbox?: ConfirmDialogCheckbox
}

export interface AppState {
  // Global settings
  theme: 'light' | 'dark'
  fontSize: number
  uiScale: number
  settingsOpen: boolean
  confirmDialog: ConfirmDialogState | null

  // Project management
  projects: ProjectMeta[]
  activeProjectId: string | null

  // Active project data (loaded from per-project file)
  projectName: string | null
  projectPath: string | null
  projectRemote: string | null
  projectIsGit: boolean
  workspaces: Workspace[]
  activeAgentId: string | null

  // Theme/font/settings/dialog actions
  setTheme: (theme: 'light' | 'dark') => void
  setFontSize: (size: number) => void
  setUiScale: (scale: number) => void
  zoomIn: () => void
  zoomOut: () => void
  zoomReset: () => void
  toggleSettings: () => void
  showConfirmDialog: (state: ConfirmDialogState) => void
  dismissConfirmDialog: () => void

  // Project actions
  openProject: (dirPath: string) => Promise<void>
  switchProject: (projectId: string) => Promise<void>
  removeProject: (projectId: string) => void
  renameProject: (projectId: string, name: string) => Promise<void>
  refreshProjectGit: () => Promise<void>

  // Workspace actions (replaces group actions)
  addWorkspace: (name: string) => Promise<void>
  addWorktree: (name: string, branch: string, newBranch: boolean) => Promise<boolean>
  removeWorkspace: (workspaceId: string, removeFromDisk?: boolean) => void
  renameWorkspace: (workspaceId: string, name: string) => void
  toggleWorkspaceCollapsed: (workspaceId: string) => void

  // Agent actions
  addAgent: (workspaceId: string, name: string, cwd?: string) => Promise<void>
  removeAgent: (agentId: string, deleteSession?: boolean) => void
  renameAgent: (agentId: string, name: string) => void
  resumeAgent: (agentId: string) => Promise<void>
  setActiveAgent: (agentId: string | null) => void
  closeTab: (agentId: string) => void
  detachAgent: (agentId: string) => void
  reattachAgent: (agentId: string) => void
  stopAgent: (agentId: string) => void
  importAgent: (workspaceId: string, name: string, sessionId: string) => void

  // Bottom panel
  bottomPanelOpen: boolean
  bottomShells: BottomShell[]
  activeBottomShellId: string | null
  toggleBottomPanel: () => void
  addBottomShell: () => void
  removeBottomShell: (shellId: string) => void
  setActiveBottomShell: (shellId: string) => void

  // Persistence
  hydrateFromDisk: () => Promise<void>
  persist: () => void
}
