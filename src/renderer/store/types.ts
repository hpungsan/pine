export interface Agent {
  id: string
  name: string
  sessionId: string
  cwd: string
  status: 'alive' | 'dead'
  order: number
  pid: number | null
  ptyId: string | null
  createdAt: number
  lastActiveAt: number
}

export interface Group {
  id: string
  name: string
  order: number
  collapsed: boolean
  agents: Agent[]
}

export interface Workspace {
  groups: Group[]
  activeAgentId: string | null
}

export interface PersistedState {
  groups: Array<Omit<Group, 'agents'> & {
    agents: Array<Omit<Agent, 'pid' | 'ptyId'> & { status: 'dead' }>
  }>
  activeAgentId: string | null
  theme?: 'light' | 'dark'
  fontSize?: number
}

export interface BottomShell {
  id: string
  name: string
  ptyId: string
}

export interface ConfirmDialogState {
  title: string
  message: string
  confirmLabel: string
  destructive: boolean
  onConfirm: () => void
}

export interface AppState extends Workspace {
  // Theme
  theme: 'light' | 'dark'
  setTheme: (theme: 'light' | 'dark') => void

  // Font
  fontSize: number
  setFontSize: (size: number) => void
  zoomIn: () => void
  zoomOut: () => void
  zoomReset: () => void

  // Settings
  settingsOpen: boolean
  toggleSettings: () => void

  // Dialogs
  confirmDialog: ConfirmDialogState | null
  showConfirmDialog: (state: ConfirmDialogState) => void
  dismissConfirmDialog: () => void

  // Group actions
  addGroup: (name: string) => void
  removeGroup: (groupId: string) => void
  renameGroup: (groupId: string, name: string) => void
  toggleGroupCollapsed: (groupId: string) => void

  // Agent actions
  addAgent: (groupId: string, name: string, cwd: string) => Promise<void>
  removeAgent: (agentId: string) => void
  renameAgent: (agentId: string, name: string) => void
  resumeAgent: (agentId: string) => Promise<void>
  setActiveAgent: (agentId: string | null) => void
  closeTab: (agentId: string) => void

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
