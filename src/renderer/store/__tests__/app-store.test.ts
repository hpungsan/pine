import { describe, test, expect, beforeAll, beforeEach } from 'bun:test'
import type { Agent, Workspace, AppState } from '../types'

let useAppStore: typeof import('../app-store').useAppStore

beforeAll(async () => {
  ;(globalThis as any).window = {
    api: {
      pty: { create: async () => 'mock-pty', destroy: () => {}, onExit: () => () => {}, list: async () => [] },
      state: { save: async () => {}, saveSync: () => {}, load: async () => null },
      project: { save: async () => {}, saveSync: () => {}, load: async () => null, delete: async () => {} },
      git: {
        isRepo: async () => false,
        getBranch: async () => 'main',
        getRemote: async () => null,
        getRoot: async (p: string) => p,
        getBranches: async () => [],
        branchExists: async () => false,
        createWorktree: async () => '',
        removeWorktree: async () => {},
        pruneWorktrees: async () => {},
        getMergedBranches: async () => [],
        deleteBranch: async () => {},
      },
      app: { deleteClaudeSession: async () => {}, claudeSessionExists: async () => false, getHomeDir: () => '/tmp' },
      pine: { ensureHooks: async () => {}, clearActivity: async () => {}, pathExists: async () => true, onActivityUpdate: () => () => {}, onAgentNotify: () => () => {} },
      menu: { onToggleTerminal: () => () => {}, onNewTerminal: () => () => {} },
    },
    addEventListener: () => {},
    removeEventListener: () => {},
  }
  const mod = await import('../app-store')
  useAppStore = mod.useAppStore
})

const makeAgent = (overrides?: Partial<Agent>): Agent => ({
  id: crypto.randomUUID(),
  name: 'Agent 1',
  sessionId: 'sess-1',
  cwd: null,
  status: 'dead',
  ptyId: null,
  attached: true,
  activity: null,
  createdAt: 1,
  lastActiveAt: 1,
  ...overrides,
})

const makeWorkspace = (overrides?: Partial<Workspace>): Workspace => ({
  id: 'ws-1',
  name: 'Main',
  type: 'base',
  branch: 'main',
  path: '/tmp/repo',
  collapsed: false,
  agents: [],
  ...overrides,
})

function seedState(overrides?: Partial<AppState>) {
  useAppStore.setState({
    theme: 'dark',
    fontSize: 13,
    uiScale: 1.0,
    settingsOpen: false,
    confirmDialog: null,
    projects: [{ id: 'p-1', name: 'Repo', path: '/tmp/repo' }],
    activeProjectId: 'p-1',
    projectName: 'Repo',
    projectPath: '/tmp/repo',
    projectRemote: null,
    projectIsGit: true,
    workspaces: [makeWorkspace()],
    activeAgentId: null,
    bottomPanelOpen: false,
    bottomShells: [],
    activeBottomShellId: null,
    ...overrides,
  } as any)
}

beforeEach(() => {
  seedState()
})

// ── setFontSize clamping ──

describe('setFontSize', () => {
  test('accepts value within range', () => {
    useAppStore.getState().setFontSize(16)
    expect(useAppStore.getState().fontSize).toBe(16)
  })

  test('clamps below minimum to 8', () => {
    useAppStore.getState().setFontSize(2)
    expect(useAppStore.getState().fontSize).toBe(8)
  })

  test('clamps above maximum to 32', () => {
    useAppStore.getState().setFontSize(100)
    expect(useAppStore.getState().fontSize).toBe(32)
  })
})

// ── setUiScale clamping ──

describe('setUiScale', () => {
  test('accepts value within range', () => {
    useAppStore.getState().setUiScale(1.0)
    expect(useAppStore.getState().uiScale).toBe(1.0)
  })

  test('clamps below minimum to 0.8', () => {
    useAppStore.getState().setUiScale(0.5)
    expect(useAppStore.getState().uiScale).toBe(0.8)
  })

  test('clamps above maximum to 1.4', () => {
    useAppStore.getState().setUiScale(2.0)
    expect(useAppStore.getState().uiScale).toBe(1.4)
  })
})

// ── renameWorkspace ──

describe('renameWorkspace', () => {
  test('renames existing workspace', () => {
    useAppStore.getState().renameWorkspace('ws-1', 'Renamed')
    const ws = useAppStore.getState().workspaces.find((w) => w.id === 'ws-1')
    expect(ws?.name).toBe('Renamed')
  })
})

// ── renameAgent ──

describe('renameAgent', () => {
  test('renames agent nested in workspace', () => {
    const agent = makeAgent({ id: 'a-1' })
    seedState({ workspaces: [makeWorkspace({ agents: [agent] })] })

    useAppStore.getState().renameAgent('a-1', 'New Name')
    const found = useAppStore.getState().workspaces[0].agents.find((a) => a.id === 'a-1')
    expect(found?.name).toBe('New Name')
  })
})

// ── toggleWorkspaceCollapsed ──

describe('toggleWorkspaceCollapsed', () => {
  test('toggles collapsed false → true → false', () => {
    expect(useAppStore.getState().workspaces[0].collapsed).toBe(false)

    useAppStore.getState().toggleWorkspaceCollapsed('ws-1')
    expect(useAppStore.getState().workspaces[0].collapsed).toBe(true)

    useAppStore.getState().toggleWorkspaceCollapsed('ws-1')
    expect(useAppStore.getState().workspaces[0].collapsed).toBe(false)
  })
})

// ── importAgent ──

describe('importAgent', () => {
  test('imports agent with correct shape and sets activeAgentId', () => {
    useAppStore.getState().importAgent('ws-1', 'Imported', 'sess-abc')

    const ws = useAppStore.getState().workspaces[0]
    expect(ws.agents).toHaveLength(1)

    const agent = ws.agents[0]
    expect(agent.name).toBe('Imported')
    expect(agent.sessionId).toBe('sess-abc')
    expect(agent.status).toBe('dead')
    expect(agent.ptyId).toBeNull()
    expect(agent.attached).toBe(true)
    expect(useAppStore.getState().activeAgentId).toBe(agent.id)
  })

  test('no-ops when workspace does not exist', () => {
    const before = useAppStore.getState().workspaces
    useAppStore.getState().importAgent('nonexistent', 'Ghost', 'sess-x')
    expect(useAppStore.getState().workspaces).toEqual(before)
    expect(useAppStore.getState().activeAgentId).toBeNull()
  })

  test('lands in correct workspace only', () => {
    const ws2 = makeWorkspace({ id: 'ws-2', name: 'Other' })
    seedState({ workspaces: [makeWorkspace(), ws2] })

    useAppStore.getState().importAgent('ws-2', 'Target', 'sess-target')

    expect(useAppStore.getState().workspaces[0].agents).toHaveLength(0)
    expect(useAppStore.getState().workspaces[1].agents).toHaveLength(1)
    expect(useAppStore.getState().workspaces[1].agents[0].name).toBe('Target')
  })
})

// ── removeAgent active-agent fallback ──

describe('removeAgent', () => {
  test('removing non-active agent leaves activeAgentId unchanged', () => {
    const a1 = makeAgent({ id: 'a-1' })
    const a2 = makeAgent({ id: 'a-2' })
    seedState({
      workspaces: [makeWorkspace({ agents: [a1, a2] })],
      activeAgentId: 'a-1',
    })

    useAppStore.getState().removeAgent('a-2')
    expect(useAppStore.getState().activeAgentId).toBe('a-1')
  })

  test('removing active agent falls back to last remaining agent', () => {
    const a1 = makeAgent({ id: 'a-1' })
    const a2 = makeAgent({ id: 'a-2' })
    seedState({
      workspaces: [makeWorkspace({ agents: [a1, a2] })],
      activeAgentId: 'a-2',
    })

    useAppStore.getState().removeAgent('a-2')
    expect(useAppStore.getState().activeAgentId).toBe('a-1')
  })

  test('removing active agent with no others left sets null', () => {
    const a1 = makeAgent({ id: 'a-1' })
    seedState({
      workspaces: [makeWorkspace({ agents: [a1] })],
      activeAgentId: 'a-1',
    })

    useAppStore.getState().removeAgent('a-1')
    expect(useAppStore.getState().activeAgentId).toBeNull()
  })
})

// ── detachAgent next-agent selection ──

describe('detachAgent', () => {
  test('detaching non-active agent leaves activeAgentId unchanged', () => {
    const a1 = makeAgent({ id: 'a-1', status: 'alive', ptyId: 'pty-1' })
    const a2 = makeAgent({ id: 'a-2', status: 'alive', ptyId: 'pty-2' })
    seedState({
      workspaces: [makeWorkspace({ agents: [a1, a2] })],
      activeAgentId: 'a-1',
    })

    useAppStore.getState().detachAgent('a-2')
    expect(useAppStore.getState().activeAgentId).toBe('a-1')
    const detached = useAppStore.getState().workspaces[0].agents.find((a) => a.id === 'a-2')
    expect(detached?.attached).toBe(false)
  })

  test('detaching active agent picks last attached agent with ptyId', () => {
    const a1 = makeAgent({ id: 'a-1', status: 'alive', ptyId: 'pty-1' })
    const a2 = makeAgent({ id: 'a-2', status: 'alive', ptyId: 'pty-2' })
    seedState({
      workspaces: [makeWorkspace({ agents: [a1, a2] })],
      activeAgentId: 'a-2',
    })

    useAppStore.getState().detachAgent('a-2')
    expect(useAppStore.getState().activeAgentId).toBe('a-1')
  })

  test('detaching active agent with no other attached agents sets null', () => {
    const a1 = makeAgent({ id: 'a-1', status: 'alive', ptyId: 'pty-1' })
    seedState({
      workspaces: [makeWorkspace({ agents: [a1] })],
      activeAgentId: 'a-1',
    })

    useAppStore.getState().detachAgent('a-1')
    expect(useAppStore.getState().activeAgentId).toBeNull()
  })

  test('detaching already-detached agent is a no-op', () => {
    const a1 = makeAgent({ id: 'a-1', status: 'alive', ptyId: 'pty-1', attached: false })
    seedState({
      workspaces: [makeWorkspace({ agents: [a1] })],
      activeAgentId: 'a-1',
    })

    useAppStore.getState().detachAgent('a-1')
    // activeAgentId unchanged — guard returns early before any mutation
    expect(useAppStore.getState().activeAgentId).toBe('a-1')
  })
})

// ── addWorkspace ──

describe('addWorkspace', () => {
  test('adds base workspace with correct shape', async () => {
    ;(window as any).api.git.isRepo = async () => true
    ;(window as any).api.git.getBranch = async () => 'main'

    await useAppStore.getState().addWorkspace('Second')

    const workspaces = useAppStore.getState().workspaces
    expect(workspaces).toHaveLength(2)

    const added = workspaces[1]
    expect(added.name).toBe('Second')
    expect(added.type).toBe('base')
    expect(added.branch).toBe('main')
    expect(added.path).toBe('/tmp/repo')
    expect(added.collapsed).toBe(false)
    expect(added.agents).toEqual([])
  })

  test('returns silently when no projectPath', async () => {
    seedState({ projectPath: null } as any)

    const before = useAppStore.getState().workspaces.length
    await useAppStore.getState().addWorkspace('Nope')
    expect(useAppStore.getState().workspaces).toHaveLength(before)
  })
})

// ── toggleSettings ──

describe('toggleSettings', () => {
  test('toggles settingsOpen', () => {
    expect(useAppStore.getState().settingsOpen).toBe(false)
    useAppStore.getState().toggleSettings()
    expect(useAppStore.getState().settingsOpen).toBe(true)
    useAppStore.getState().toggleSettings()
    expect(useAppStore.getState().settingsOpen).toBe(false)
  })
})
