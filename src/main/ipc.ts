import { ipcMain, dialog, BrowserWindow } from 'electron'
import { join, resolve } from 'path'
import { homedir } from 'os'
import { mkdir, writeFile, readFile, readdir, stat, open, rename, unlink, access } from 'fs/promises'
import { mkdirSync, writeFileSync } from 'fs'
import { IPC } from '../shared/ipc-channels'
import { PtyManager } from './pty-manager'
import { GitService } from './git-service'

const ptyManager = new PtyManager()
const gitService = new GitService()
const STATE_DIR = join(homedir(), '.pine')
const PROJECTS_DIR = join(STATE_DIR, 'projects')
const STATE_FILE = join(STATE_DIR, 'state.json')
const STATE_TMP = join(STATE_DIR, 'state.json.tmp')

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function safeProjectPath(id: string): string {
  if (!UUID_RE.test(id)) throw new Error('Invalid project id')
  const file = resolve(PROJECTS_DIR, `${id}.json`)
  if (!file.startsWith(PROJECTS_DIR + '/')) throw new Error('Invalid project id')
  return file
}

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

  // ── Git handlers ──
  ipcMain.handle(IPC.GIT_IS_REPO, async (_e, cwd: string) => {
    return gitService.isRepo(cwd)
  })

  ipcMain.handle(IPC.GIT_GET_ROOT, async (_e, cwd: string) => {
    return gitService.getRoot(cwd)
  })

  ipcMain.handle(IPC.GIT_GET_BRANCH, async (_e, cwd: string) => {
    return gitService.getCurrentBranch(cwd)
  })

  ipcMain.handle(IPC.GIT_GET_REMOTE, async (_e, cwd: string) => {
    return gitService.getRemoteUrl(cwd)
  })

  // ── Per-project persistence ──
  ipcMain.handle(IPC.PROJECT_SAVE, async (_e, id: string, data: unknown) => {
    const file = safeProjectPath(id)
    await mkdir(PROJECTS_DIR, { recursive: true })
    const tmp = file + '.tmp'
    await writeFile(tmp, JSON.stringify(data, null, 2), 'utf-8')
    await rename(tmp, file)
  })

  ipcMain.on(IPC.PROJECT_SAVE_SYNC, (event, id: string, data: unknown) => {
    try {
      const file = safeProjectPath(id)
      mkdirSync(PROJECTS_DIR, { recursive: true })
      writeFileSync(file, JSON.stringify(data, null, 2), 'utf-8')
      event.returnValue = true
    } catch {
      event.returnValue = false
    }
  })

  ipcMain.handle(IPC.PROJECT_LOAD, async (_e, id: string) => {
    try {
      const file = safeProjectPath(id)
      const raw = await readFile(file, 'utf-8')
      return JSON.parse(raw)
    } catch {
      return null
    }
  })

  ipcMain.handle(IPC.PROJECT_DELETE, async (_e, id: string) => {
    try {
      const file = safeProjectPath(id)
      await unlink(file)
    } catch {
      // File may not exist, that's fine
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

  // List Claude Code session files for a project directory.
  ipcMain.handle(IPC.APP_LIST_CLAUDE_SESSIONS, async (_e, projectPath: string) => {
    const encoded = '-' + projectPath.split('/').filter(Boolean).join('-')
    const dir = join(homedir(), '.claude', 'projects', encoded)
    try {
      const entries = await readdir(dir, { withFileTypes: true })
      const results: Array<{ sessionId: string; lastModified: number; sizeBytes: number; firstMessage: string | null }> = []
      for (const entry of entries) {
        if (!entry.isFile()) continue
        if (!entry.name.endsWith('.jsonl')) continue
        const name = entry.name.slice(0, -6)
        if (!UUID_RE.test(name)) continue
        const filePath = join(dir, entry.name)
        const fileStat = await stat(filePath)
        let firstMessage: string | null = null
        try {
          const fh = await open(filePath, 'r')
          try {
            const buf = Buffer.alloc(8192)
            const { bytesRead } = await fh.read(buf, 0, 8192, 0)
            const chunk = buf.toString('utf-8', 0, bytesRead)
            for (const line of chunk.split('\n')) {
              if (!line.trim()) continue
              try {
                const obj = JSON.parse(line)
                if (obj.type === 'user' && obj.message?.content) {
                  const text = typeof obj.message.content === 'string'
                    ? obj.message.content
                    : Array.isArray(obj.message.content)
                    ? obj.message.content.map((b: { text?: string }) => b.text ?? '').join('')
                    : ''
                  firstMessage = text.replace(/\s+/g, ' ').trim().slice(0, 80)
                  break
                }
              } catch { /* skip malformed lines */ }
            }
          } finally {
            await fh.close()
          }
        } catch { /* skip unreadable files */ }
        results.push({ sessionId: name, lastModified: fileStat.mtimeMs, sizeBytes: fileStat.size, firstMessage })
      }
      results.sort((a, b) => b.lastModified - a.lastModified)
      return results
    } catch {
      return []
    }
  })

  // Preview a Claude Code session — read first 512KB, extract user/assistant messages.
  ipcMain.handle(IPC.APP_PREVIEW_CLAUDE_SESSION, async (_e, projectPath: string, sessionId: string) => {
    if (!UUID_RE.test(sessionId)) return []
    const encoded = '-' + projectPath.split('/').filter(Boolean).join('-')
    const filePath = join(homedir(), '.claude', 'projects', encoded, `${sessionId}.jsonl`)
    try {
      const fh = await open(filePath, 'r')
      try {
        const buf = Buffer.alloc(524288)
        const { bytesRead } = await fh.read(buf, 0, 524288, 0)
        const chunk = buf.toString('utf-8', 0, bytesRead)
        const messages: Array<{ role: 'user' | 'assistant'; text: string }> = []
        for (const line of chunk.split('\n')) {
          if (!line.trim()) continue
          try {
            const obj = JSON.parse(line)
            if (obj.type === 'user' && obj.message?.content) {
              // Skip tool-result messages — only keep actual human input
              if (Array.isArray(obj.message.content) && obj.message.content.every((b: { type?: string }) => b.type === 'tool_result')) continue
              const text = typeof obj.message.content === 'string'
                ? obj.message.content
                : Array.isArray(obj.message.content)
                ? obj.message.content.filter((b: { type?: string }) => b.type === 'text').map((b: { text?: string }) => b.text ?? '').join('')
                : ''
              if (text.trim()) {
                messages.push({ role: 'user', text: text.replace(/\s+/g, ' ').trim().slice(0, 200) })
              }
            } else if (obj.type === 'assistant' && obj.message?.content) {
              const text = typeof obj.message.content === 'string'
                ? obj.message.content
                : Array.isArray(obj.message.content)
                ? obj.message.content.filter((b: { type?: string }) => b.type === 'text').map((b: { text?: string }) => b.text ?? '').join('')
                : ''
              if (text.trim()) {
                messages.push({ role: 'assistant', text: text.replace(/\s+/g, ' ').trim().slice(0, 200) })
              }
            }
          } catch { /* skip malformed lines */ }
        }
        return messages.slice(0, 50)
      } finally {
        await fh.close()
      }
    } catch {
      return []
    }
  })

  // Delete a Claude Code session file from disk.
  ipcMain.handle(IPC.APP_DELETE_CLAUDE_SESSION, async (_e, projectPath: string, sessionId: string) => {
    if (!UUID_RE.test(sessionId)) return
    const encoded = '-' + projectPath.split('/').filter(Boolean).join('-')
    const file = join(homedir(), '.claude', 'projects', encoded, `${sessionId}.jsonl`)
    try {
      await unlink(file)
    } catch (err: unknown) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
    }
  })

  // Check if a Claude Code session file exists on disk.
  // Session files live at ~/.claude/projects/-<path-with-dashes>/<sessionId>.jsonl
  ipcMain.handle(IPC.APP_CLAUDE_SESSION_EXISTS, async (_e, projectPath: string, sessionId: string) => {
    if (!UUID_RE.test(sessionId)) return false
    const encoded = '-' + projectPath.split('/').filter(Boolean).join('-')
    const file = join(homedir(), '.claude', 'projects', encoded, `${sessionId}.jsonl`)
    try {
      await access(file)
      return true
    } catch {
      return false
    }
  })
}
