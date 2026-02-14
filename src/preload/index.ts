import { contextBridge, ipcRenderer } from 'electron'
import { homedir } from 'os'
import { IPC } from '../shared/ipc-channels'

const api = {
  pty: {
    create: (workingDir: string, command?: string[]) =>
      ipcRenderer.invoke(IPC.PTY_CREATE, workingDir, command),
    write: (ptyId: string, data: string) =>
      ipcRenderer.send(IPC.PTY_WRITE, ptyId, data),
    resize: (ptyId: string, cols: number, rows: number) =>
      ipcRenderer.send(IPC.PTY_RESIZE, ptyId, cols, rows),
    destroy: (ptyId: string) =>
      ipcRenderer.send(IPC.PTY_DESTROY, ptyId),
    list: () =>
      ipcRenderer.invoke(IPC.PTY_LIST) as Promise<string[]>,
    reattach: (ptyId: string) =>
      ipcRenderer.invoke(IPC.PTY_REATTACH, ptyId) as Promise<boolean>,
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

  app: {
    selectDirectory: () =>
      ipcRenderer.invoke(IPC.APP_SELECT_DIRECTORY) as Promise<string | null>,
    getHomeDir: () => homedir(),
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
}

contextBridge.exposeInMainWorld('api', api)

export type ElectronAPI = typeof api
