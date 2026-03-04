import { ipcMain, dialog, BrowserWindow } from 'electron'
import { join } from 'path'
import { homedir } from 'os'
import { mkdir, writeFile, readFile, readdir, stat, open, rename, unlink, access } from 'fs/promises'
import { mkdirSync, writeFileSync } from 'fs'
import { IPC } from '../shared/ipc-channels'
import { UUID_RE } from '../shared/constants'
import { PtyManager } from './pty-manager'
import { GitService } from './git-service'
import { GhService } from './gh-service'
import { HooksManager } from './hooks-manager'
import { GitHeadWatcher } from './git-head-watcher'
import {
  safeProjectPath,
  claudeSessionDir,
  claudeSessionFile,
  extractFirstUserMessage,
  extractPreviewMessages,
} from './session-utils'

const ptyManager = new PtyManager()
const gitService = new GitService()
const ghService = new GhService()
const hooksManager = new HooksManager()
let gitHeadWatcher: GitHeadWatcher | null = null
const STATE_DIR = process.env.PINE_STATE_DIR || join(homedir(), '.pine')
const PROJECTS_DIR = join(STATE_DIR, 'projects')
const STATE_FILE = join(STATE_DIR, 'state.json')
const STATE_TMP = join(STATE_DIR, 'state.json.tmp')

export function getPtyManager(): PtyManager {
  return ptyManager
}

export function getHooksManager(): HooksManager {
  return hooksManager
}

export function getGitHeadWatcher(): GitHeadWatcher {
  if (!gitHeadWatcher) throw new Error('GitHeadWatcher not initialized')
  return gitHeadWatcher
}

export function registerIpcHandlers(getMainWindow: () => BrowserWindow | null): void {
  // ── PTY handlers ──
  // Allowlist: only 'claude' (agents) or no command (bottom shells) permitted.
  ipcMain.handle(IPC.PTY_CREATE, async (_e, workingDir: string, command?: string[], extraEnv?: Record<string, string>) => {
    if (command && command.length > 0 && command[0] !== 'claude') {
      throw new Error(`PTY command not allowed: ${command[0]}`)
    }
    const win = BrowserWindow.fromWebContents(_e.sender)
    if (!win) throw new Error('No window found')
    return ptyManager.create(workingDir, win.webContents, command, extraEnv)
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

  ipcMain.handle(IPC.GIT_GET_BRANCHES, async (_e, cwd: string) => {
    return gitService.getBranches(cwd)
  })

  ipcMain.handle(IPC.GIT_BRANCH_EXISTS, async (_e, repoPath: string, branch: string) => {
    return gitService.branchExists(repoPath, branch)
  })

  ipcMain.handle(IPC.GIT_CREATE_WORKTREE, async (_e, repoPath: string, name: string, branch: string, newBranch: boolean) => {
    return gitService.createWorktree(repoPath, name, branch, newBranch)
  })

  ipcMain.handle(IPC.GIT_REMOVE_WORKTREE, async (_e, repoPath: string, worktreePath: string, branch?: string, force?: boolean) => {
    return gitService.removeWorktree(repoPath, worktreePath, branch, force)
  })

  ipcMain.handle(IPC.GIT_PRUNE_WORKTREES, async (_e, repoPath: string) => {
    return gitService.pruneWorktrees(repoPath)
  })

  ipcMain.handle(IPC.GIT_GET_MERGED_BRANCHES, async (_e, repoPath: string) => {
    return gitService.getMergedBranches(repoPath)
  })

  ipcMain.handle(IPC.GIT_DELETE_BRANCH, async (_e, repoPath: string, branch: string) => {
    return gitService.deleteBranch(repoPath, branch)
  })

  ipcMain.handle(IPC.GIT_CLONE, async (_e, url: string, parentDir: string) => {
    return gitService.clone(url, parentDir)
  })

  // ── GitHub CLI handlers ──
  ipcMain.handle(IPC.GH_AVAILABLE, async () => {
    return ghService.ghAvailable()
  })

  ipcMain.handle(IPC.GH_LIST_REPOS, async () => {
    return ghService.ghListRepos()
  })

  // ── Per-project persistence ──
  ipcMain.handle(IPC.PROJECT_SAVE, async (_e, id: string, data: unknown) => {
    const file = safeProjectPath(PROJECTS_DIR, id)
    await mkdir(PROJECTS_DIR, { recursive: true })
    const tmp = file + '.tmp'
    await writeFile(tmp, JSON.stringify(data, null, 2), 'utf-8')
    await rename(tmp, file)
  })

  ipcMain.on(IPC.PROJECT_SAVE_SYNC, (event, id: string, data: unknown) => {
    try {
      const file = safeProjectPath(PROJECTS_DIR, id)
      mkdirSync(PROJECTS_DIR, { recursive: true })
      writeFileSync(file, JSON.stringify(data, null, 2), 'utf-8')
      event.returnValue = true
    } catch {
      event.returnValue = false
    }
  })

  ipcMain.handle(IPC.PROJECT_LOAD, async (_e, id: string) => {
    try {
      const file = safeProjectPath(PROJECTS_DIR, id)
      const raw = await readFile(file, 'utf-8')
      return JSON.parse(raw)
    } catch {
      return null
    }
  })

  ipcMain.handle(IPC.PROJECT_DELETE, async (_e, id: string) => {
    try {
      const file = safeProjectPath(PROJECTS_DIR, id)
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
    const dir = claudeSessionDir(projectPath)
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
            firstMessage = extractFirstUserMessage(chunk)
          } finally {
            await fh.close()
          }
        } catch { /* skip unreadable files */ }
        // Skip files that contain no user messages (e.g. file-history-snapshot only).
        if (!firstMessage) continue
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
    const filePath = claudeSessionFile(projectPath, sessionId)
    try {
      const fh = await open(filePath, 'r')
      try {
        const buf = Buffer.alloc(524288)
        const { bytesRead } = await fh.read(buf, 0, 524288, 0)
        const chunk = buf.toString('utf-8', 0, bytesRead)
        return extractPreviewMessages(chunk)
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
    const file = claudeSessionFile(projectPath, sessionId)
    try {
      await unlink(file)
    } catch (err: unknown) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
    }
  })

  // Check if a Claude Code session file exists on disk.
  ipcMain.handle(IPC.APP_CLAUDE_SESSION_EXISTS, async (_e, projectPath: string, sessionId: string) => {
    if (!UUID_RE.test(sessionId)) return false
    const file = claudeSessionFile(projectPath, sessionId)
    try {
      await access(file)
      return true
    } catch {
      return false
    }
  })

  // ── Pine hooks ──
  ipcMain.handle(IPC.PINE_ENSURE_HOOKS, async (_e, projectPath: string) => {
    await hooksManager.ensureHooksConfigured(projectPath)
  })

  // Git HEAD watcher — instant branch detection
  gitHeadWatcher = new GitHeadWatcher(getMainWindow)
  ipcMain.handle(IPC.PINE_WATCH_PROJECT, async (_e, projectPath: string | null) => {
    await gitHeadWatcher!.watchProject(projectPath)
  })

  ipcMain.handle(IPC.PINE_PATH_EXISTS, async (_e, path: string) => {
    try {
      await access(path)
      return true
    } catch {
      return false
    }
  })

  // Clear stale activity + notify markers for an agent (e.g. before resume after hard-stop)
  ipcMain.handle(IPC.PINE_CLEAR_ACTIVITY, async (_e, agentId: string) => {
    if (!UUID_RE.test(agentId)) return
    const tmpBase = process.env.PINE_TMP_DIR || '/tmp'
    for (const dir of [`${tmpBase}/pine-activity`, `${tmpBase}/pine-notify`]) {
      try {
        await unlink(`${dir}/${agentId}`)
      } catch (err: unknown) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
      }
    }
  })
}
