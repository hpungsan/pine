import { app, BrowserWindow, Menu } from 'electron'
import type { MenuItemConstructorOptions } from 'electron'
import { execSync } from 'child_process'
import { join } from 'path'
import { registerIpcHandlers, getPtyManager, getHooksManager, getGitHeadWatcher } from './ipc'
import { StatusWatcher } from './status-watcher'
import { IPC } from '../shared/ipc-channels'

// macOS GUI apps launched from Finder/Dock inherit launchd's minimal PATH
// (/usr/bin:/bin:/usr/sbin:/sbin), missing user-installed binaries like `claude`.
// Source the user's shell to get the real PATH before any PTY spawning.
function fixPath(): void {
  if (process.platform !== 'darwin') return
  try {
    const shell = process.env.SHELL || '/bin/zsh'
    const result = execSync(`${shell} -ilc 'printf "%s" "$PATH"'`, {
      encoding: 'utf-8',
      timeout: 5000,
    })
    if (result) process.env.PATH = result
  } catch {
    // Shell sourcing failed — keep the existing PATH
  }
}

fixPath()

let mainWindow: BrowserWindow | null = null

function createWindow(): void {
  const isTest = !!process.env.CI_TEST
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 12, y: 12 },
    backgroundColor: '#1a1a1a',
    show: false,
    paintWhenInitiallyHidden: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: false,
      // Keep timers/rendering predictable even if the window is never shown during e2e.
      backgroundThrottling: !isTest,
    },
  })

  mainWindow.on('ready-to-show', () => {
    // "Headless-ish" for Playwright Electron runs: don't show the window unless explicitly requested.
    if (isTest && process.env.PINE_E2E_SHOW_WINDOW !== '1') return
    mainWindow?.show()
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.setName('Pine')

app.whenReady().then(() => {
  const isDev = !!process.env.ELECTRON_RENDERER_URL

  const menuTemplate: MenuItemConstructorOptions[] = [
    {
      label: app.name,
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        {
          label: 'Zoom In',
          accelerator: 'CmdOrCtrl+=',
          click: () => mainWindow?.webContents.send(IPC.MENU_ZOOM_IN),
        },
        {
          label: 'Zoom Out',
          accelerator: 'CmdOrCtrl+-',
          click: () => mainWindow?.webContents.send(IPC.MENU_ZOOM_OUT),
        },
        {
          label: 'Reset Zoom',
          accelerator: 'CmdOrCtrl+0',
          click: () => mainWindow?.webContents.send(IPC.MENU_ZOOM_RESET),
        },
        ...(isDev
          ? [
              { type: 'separator' as const },
              { role: 'reload' as const },
              { role: 'forceReload' as const },
              { type: 'separator' as const },
              { role: 'toggleDevTools' as const },
            ]
          : []),
      ],
    },
    {
      label: 'Terminal',
      submenu: [
        {
          label: 'Toggle Terminal',
          accelerator: 'CmdOrCtrl+J',
          click: () => mainWindow?.webContents.send(IPC.MENU_TOGGLE_TERMINAL),
        },
        {
          label: 'New Terminal',
          click: () => mainWindow?.webContents.send(IPC.MENU_NEW_TERMINAL),
        },
      ],
    },
    {
      label: 'Window',
      submenu: [{ role: 'minimize' }, { role: 'zoom' }],
    },
  ]
  const menu = Menu.buildFromTemplate(menuTemplate)
  Menu.setApplicationMenu(menu)

  registerIpcHandlers(() => mainWindow)
  createWindow()

  // Ensure hook scripts exist
  getHooksManager().ensureScripts().catch(console.error)

  // Start status watcher
  const statusWatcher = new StatusWatcher(() => mainWindow)
  statusWatcher.cleanup().catch(console.error)
  statusWatcher.start()

  app.on('before-quit', () => {
    statusWatcher.stop()
    getGitHeadWatcher().stopAll()
    getPtyManager().destroyAll()
  })

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
