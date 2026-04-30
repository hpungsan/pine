import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { homedir } from 'os'
import { IPC } from '../shared/ipc-channels'
import type { GhRepo } from '../shared/gh-types'

const api = {
  pty: {
    create: (workingDir: string, command?: string[], extraEnv?: Record<string, string>) =>
      ipcRenderer.invoke(IPC.PTY_CREATE, workingDir, command, extraEnv),
    write: (ptyId: string, data: string) =>
      ipcRenderer.send(IPC.PTY_WRITE, ptyId, data),
    resize: (ptyId: string, cols: number, rows: number) =>
      ipcRenderer.send(IPC.PTY_RESIZE, ptyId, cols, rows),
    destroy: (ptyId: string) =>
      ipcRenderer.send(IPC.PTY_DESTROY, ptyId),
    list: () =>
      ipcRenderer.invoke(IPC.PTY_LIST) as Promise<string[]>,
    onData: (ptyId: string, callback: (data: string) => void) => {
      const channel = `${IPC.PTY_DATA}:${ptyId}`
      const listener = (_event: Electron.IpcRendererEvent, data: string) => callback(data)
      ipcRenderer.on(channel, listener)
      return () => { ipcRenderer.removeListener(channel, listener) }
    },
    onExit: (ptyId: string, callback: (exitCode: number) => void) => {
      const channel = `${IPC.PTY_EXIT}:${ptyId}`
      const listener = (_event: Electron.IpcRendererEvent, code: number) => callback(code)
      ipcRenderer.on(channel, listener)
      return () => { ipcRenderer.removeListener(channel, listener) }
    },
  },

  state: {
    save: (data: unknown) =>
      ipcRenderer.invoke(IPC.STATE_SAVE, data),
    saveSync: (data: unknown) =>
      ipcRenderer.sendSync(IPC.STATE_SAVE_SYNC, data) as boolean,
    load: () =>
      ipcRenderer.invoke(IPC.STATE_LOAD),
  },

  git: {
    isRepo: (cwd: string) =>
      ipcRenderer.invoke(IPC.GIT_IS_REPO, cwd) as Promise<boolean>,
    getRoot: (cwd: string) =>
      ipcRenderer.invoke(IPC.GIT_GET_ROOT, cwd) as Promise<string | null>,
    getBranch: (cwd: string) =>
      ipcRenderer.invoke(IPC.GIT_GET_BRANCH, cwd) as Promise<string>,
    getRemote: (cwd: string) =>
      ipcRenderer.invoke(IPC.GIT_GET_REMOTE, cwd) as Promise<string | null>,
    getBranches: (cwd: string) =>
      ipcRenderer.invoke(IPC.GIT_GET_BRANCHES, cwd) as Promise<string[]>,
    branchExists: (repoPath: string, branch: string) =>
      ipcRenderer.invoke(IPC.GIT_BRANCH_EXISTS, repoPath, branch) as Promise<boolean>,
    createWorktree: (repoPath: string, name: string, branch: string, newBranch: boolean) =>
      ipcRenderer.invoke(IPC.GIT_CREATE_WORKTREE, repoPath, name, branch, newBranch) as Promise<string>,
    removeWorktree: (repoPath: string, worktreePath: string, branch?: string, force?: boolean) =>
      ipcRenderer.invoke(IPC.GIT_REMOVE_WORKTREE, repoPath, worktreePath, branch, force) as Promise<void>,
    pruneWorktrees: (repoPath: string) =>
      ipcRenderer.invoke(IPC.GIT_PRUNE_WORKTREES, repoPath) as Promise<void>,
    getMergedBranches: (repoPath: string) =>
      ipcRenderer.invoke(IPC.GIT_GET_MERGED_BRANCHES, repoPath) as Promise<string[]>,
    deleteBranch: (repoPath: string, branch: string) =>
      ipcRenderer.invoke(IPC.GIT_DELETE_BRANCH, repoPath, branch) as Promise<void>,
    clone: (url: string, parentDir: string) =>
      ipcRenderer.invoke(IPC.GIT_CLONE, url, parentDir) as Promise<string>,
  },

  gh: {
    available: () =>
      ipcRenderer.invoke(IPC.GH_AVAILABLE) as Promise<boolean>,
    listRepos: () =>
      ipcRenderer.invoke(IPC.GH_LIST_REPOS) as Promise<GhRepo[]>,
  },

  project: {
    save: (id: string, data: unknown) =>
      ipcRenderer.invoke(IPC.PROJECT_SAVE, id, data),
    saveSync: (id: string, data: unknown) =>
      ipcRenderer.sendSync(IPC.PROJECT_SAVE_SYNC, id, data) as boolean,
    load: (id: string) =>
      ipcRenderer.invoke(IPC.PROJECT_LOAD, id),
    delete: (id: string) =>
      ipcRenderer.invoke(IPC.PROJECT_DELETE, id),
  },

  app: {
    selectDirectory: () =>
      ipcRenderer.invoke(IPC.APP_SELECT_DIRECTORY) as Promise<string | null>,
    claudeSessionExists: (projectPath: string, sessionId: string) =>
      ipcRenderer.invoke(IPC.APP_CLAUDE_SESSION_EXISTS, projectPath, sessionId) as Promise<boolean>,
    listClaudeSessions: (projectPath: string) =>
      ipcRenderer.invoke(IPC.APP_LIST_CLAUDE_SESSIONS, projectPath) as Promise<Array<{ sessionId: string; lastModified: number; sizeBytes: number; firstMessage: string | null }>>,
    previewClaudeSession: (projectPath: string, sessionId: string) =>
      ipcRenderer.invoke(IPC.APP_PREVIEW_CLAUDE_SESSION, projectPath, sessionId) as Promise<Array<{ role: 'user' | 'assistant'; text: string }>>,
    deleteClaudeSession: (projectPath: string, sessionId: string) =>
      ipcRenderer.invoke(IPC.APP_DELETE_CLAUDE_SESSION, projectPath, sessionId) as Promise<void>,
    getHomeDir: () => homedir(),
    getPathForFile: (file: File) => webUtils.getPathForFile(file),
  },

  menu: {
    onToggleTerminal: (callback: () => void) => {
      const listener = () => callback()
      ipcRenderer.on(IPC.MENU_TOGGLE_TERMINAL, listener)
      return () => { ipcRenderer.removeListener(IPC.MENU_TOGGLE_TERMINAL, listener) }
    },
    onNewTerminal: (callback: () => void) => {
      const listener = () => callback()
      ipcRenderer.on(IPC.MENU_NEW_TERMINAL, listener)
      return () => { ipcRenderer.removeListener(IPC.MENU_NEW_TERMINAL, listener) }
    },
    onZoomIn: (callback: () => void) => {
      const listener = () => callback()
      ipcRenderer.on(IPC.MENU_ZOOM_IN, listener)
      return () => { ipcRenderer.removeListener(IPC.MENU_ZOOM_IN, listener) }
    },
    onZoomOut: (callback: () => void) => {
      const listener = () => callback()
      ipcRenderer.on(IPC.MENU_ZOOM_OUT, listener)
      return () => { ipcRenderer.removeListener(IPC.MENU_ZOOM_OUT, listener) }
    },
    onZoomReset: (callback: () => void) => {
      const listener = () => callback()
      ipcRenderer.on(IPC.MENU_ZOOM_RESET, listener)
      return () => { ipcRenderer.removeListener(IPC.MENU_ZOOM_RESET, listener) }
    },
  },

  _test: {
    isTestMode: !!process.env.CI_TEST,
  },

  pine: {
    onActivityUpdate: (callback: (activeAgentIds: string[]) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, ids: string[]) => callback(ids)
      ipcRenderer.on(IPC.PINE_ACTIVITY_UPDATE, listener)
      return () => { ipcRenderer.removeListener(IPC.PINE_ACTIVITY_UPDATE, listener) }
    },
    onAgentNotify: (callback: (agentId: string) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, id: string) => callback(id)
      ipcRenderer.on(IPC.PINE_AGENT_NOTIFY, listener)
      return () => { ipcRenderer.removeListener(IPC.PINE_AGENT_NOTIFY, listener) }
    },
    ensureHooks: (projectPath: string) =>
      ipcRenderer.invoke(IPC.PINE_ENSURE_HOOKS, projectPath),
    clearActivity: (agentId: string) =>
      ipcRenderer.invoke(IPC.PINE_CLEAR_ACTIVITY, agentId),
    pathExists: (path: string) =>
      ipcRenderer.invoke(IPC.PINE_PATH_EXISTS, path) as Promise<boolean>,
    onGitHeadChanged: (callback: () => void) => {
      const listener = () => callback()
      ipcRenderer.on(IPC.PINE_GIT_HEAD_CHANGED, listener)
      return () => { ipcRenderer.removeListener(IPC.PINE_GIT_HEAD_CHANGED, listener) }
    },
    watchProject: (projectPath: string | null) =>
      ipcRenderer.invoke(IPC.PINE_WATCH_PROJECT, projectPath),
  },
}

contextBridge.exposeInMainWorld('api', api)

export type ElectronAPI = typeof api
