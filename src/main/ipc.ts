import { ipcMain, dialog, BrowserWindow } from 'electron'
import { join } from 'path'
import { homedir } from 'os'
import { mkdir, writeFile, readFile, rename } from 'fs/promises'
import { mkdirSync, writeFileSync } from 'fs'
import { IPC } from '../shared/ipc-channels'
import { PtyManager } from './pty-manager'

const ptyManager = new PtyManager()
const STATE_DIR = join(homedir(), '.pine')
const STATE_FILE = join(STATE_DIR, 'state.json')
const STATE_TMP = join(STATE_DIR, 'state.json.tmp')

export function getPtyManager(): PtyManager {
  return ptyManager
}

export function registerIpcHandlers(): void {
  // ── PTY handlers ──
  ipcMain.handle(IPC.PTY_CREATE, async (_e, workingDir: string, command?: string[]) => {
    const win = BrowserWindow.fromWebContents(_e.sender)
    if (!win) throw new Error('No window found')
    return ptyManager.create(workingDir, win.webContents, command)
  })

  ipcMain.on(IPC.PTY_WRITE, (_e, ptyId: string, data: string) => {
    ptyManager.write(ptyId, data)
  })

  ipcMain.on(IPC.PTY_RESIZE, (_e, ptyId: string, cols: number, rows: number) => {
    ptyManager.resize(ptyId, cols, rows)
  })

  ipcMain.on(IPC.PTY_DESTROY, (_e, ptyId: string) => {
    ptyManager.destroy(ptyId)
  })

  ipcMain.handle(IPC.PTY_LIST, async () => {
    return ptyManager.list()
  })

  ipcMain.handle(IPC.PTY_REATTACH, async (_e, ptyId: string) => {
    const win = BrowserWindow.fromWebContents(_e.sender)
    if (!win) throw new Error('No window found')
    return ptyManager.reattach(ptyId, win.webContents)
  })

  // ── State persistence ──
  ipcMain.handle(IPC.STATE_SAVE, async (_e, data: unknown) => {
    await mkdir(STATE_DIR, { recursive: true })
    await writeFile(STATE_TMP, JSON.stringify(data, null, 2), 'utf-8')
    await rename(STATE_TMP, STATE_FILE)
  })

  ipcMain.on(IPC.STATE_SAVE_SYNC, (event, data: unknown) => {
    try {
      mkdirSync(STATE_DIR, { recursive: true })
      writeFileSync(STATE_FILE, JSON.stringify(data, null, 2), 'utf-8')
      event.returnValue = true
    } catch {
      event.returnValue = false
    }
  })

  ipcMain.handle(IPC.STATE_LOAD, async () => {
    try {
      const raw = await readFile(STATE_FILE, 'utf-8')
      return JSON.parse(raw)
    } catch {
      return null
    }
  })

  // ── App handlers ──
  ipcMain.handle(IPC.APP_SELECT_DIRECTORY, async () => {
    const result = await dialog.showOpenDialog({
      properties: ['openDirectory'],
      title: 'Select Working Directory',
    })
    if (result.canceled || result.filePaths.length === 0) return null
    return result.filePaths[0]
  })
}
