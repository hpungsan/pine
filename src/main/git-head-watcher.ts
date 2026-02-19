import { watch, stat, readFile } from 'fs/promises'
import { resolve, join, basename } from 'path'
import type { BrowserWindow } from 'electron'
import { IPC } from '../shared/ipc-channels'

/**
 * Resolve the HEAD file path for a workspace directory.
 * - Normal repo (.git is directory) → <path>/.git/HEAD
 * - Worktree (.git is file with gitdir: line) → <resolved gitdir>/HEAD
 * - Non-git → null
 */
export async function resolveHeadPath(workspacePath: string): Promise<string | null> {
  const dotGit = join(workspacePath, '.git')
  try {
    const s = await stat(dotGit)
    if (s.isDirectory()) {
      return join(dotGit, 'HEAD')
    }
    if (s.isFile()) {
      const content = await readFile(dotGit, 'utf-8')
      const match = content.match(/^gitdir:\s*(.+)$/m)
      if (!match) return null
      const gitdir = resolve(workspacePath, match[1].trim())
      return join(gitdir, 'HEAD')
    }
    return null
  } catch {
    return null
  }
}

export class GitHeadWatcher {
  private watchers: AbortController[] = []
  private debounceTimer: ReturnType<typeof setTimeout> | null = null
  private generation = 0
  private getWindow: () => BrowserWindow | null

  constructor(getWindow: () => BrowserWindow | null) {
    this.getWindow = getWindow
  }

  async watchProject(projectPath: string | null): Promise<void> {
    this.stopAll()
    if (!projectPath) return
    const gen = this.generation

    // Resolve HEAD path — works for both normal repos (.git dir) and
    // worktree directories opened as projects (.git file with gitdir:).
    const headPath = await resolveHeadPath(projectPath)
    if (!headPath) return
    if (gen !== this.generation) return

    // Watch the resolved HEAD file for branch changes
    this.watchFile(headPath)

    // Also watch .git/worktrees/ for worktree workspace branch changes.
    // For normal repos, that's <projectPath>/.git/worktrees/.
    // For worktree-as-project, resolve the common git dir from the gitdir pointer
    // (e.g. gitdir: /repo/.git/worktrees/foo → common dir is /repo/.git).
    const dotGit = join(projectPath, '.git')
    let gitDir: string | null = null
    try {
      const s = await stat(dotGit)
      if (s.isDirectory()) {
        gitDir = dotGit
      } else if (s.isFile()) {
        const content = await readFile(dotGit, 'utf-8')
        const match = content.match(/^gitdir:\s*(.+)$/m)
        if (match) {
          const resolved = resolve(projectPath, match[1].trim())
          // Find the common git dir. Worktree gitdirs have a commondir file
          // (e.g. "../.."); --separate-git-dir gitdirs ARE the common dir.
          try {
            const commondir = await readFile(join(resolved, 'commondir'), 'utf-8')
            gitDir = resolve(resolved, commondir.trim())
          } catch {
            gitDir = resolved
          }
        }
      }
    } catch {
      // Not a git dir — nothing more to watch
    }

    if (!gitDir) return
    if (gen !== this.generation) return

    const worktreesDir = join(gitDir, 'worktrees')
    try {
      const ws = await stat(worktreesDir)
      if (gen !== this.generation) return
      if (ws.isDirectory()) {
        this.watchDir(worktreesDir)
      }
    } catch {
      // No worktrees directory — that's fine
    }
  }

  stopAll(): void {
    this.generation++
    for (const ac of this.watchers) {
      ac.abort()
    }
    this.watchers = []
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer)
      this.debounceTimer = null
    }
  }

  private watchFile(filePath: string): void {
    const ac = new AbortController()
    this.watchers.push(ac)
    this.startWatch(filePath, { persistent: false, signal: ac.signal }, ac)
  }

  private watchDir(dirPath: string): void {
    const ac = new AbortController()
    this.watchers.push(ac)
    this.startWatch(dirPath, { persistent: false, recursive: true, signal: ac.signal }, ac)
  }

  private startWatch(
    target: string,
    opts: { persistent: boolean; recursive?: boolean; signal: AbortSignal },
    ac: AbortController,
  ): void {
    ;(async () => {
      try {
        const watcher = watch(target, opts)
        for await (const event of watcher) {
          // For recursive directory watches, only react to HEAD file changes
          // to avoid spurious refreshes from index/log updates in worktrees.
          if (opts.recursive) {
            if (!event.filename || basename(event.filename) !== 'HEAD') {
              continue
            }
          }
          // fs.watch silently stops delivering events after a rename (inode replaced
          // during rebase/stash). Re-establish the watcher after a short delay.
          if (event.eventType === 'rename') {
            this.rewatch(target, opts, ac)
            return
          }
          this.scheduleNotify()
        }
      } catch (err: unknown) {
        // AbortError is expected when we call stopAll()
        if ((err as NodeJS.ErrnoException).name === 'AbortError') return
        // Other errors silently swallowed — poll fallback covers
      }
    })()
  }

  private rewatch(
    target: string,
    opts: { persistent: boolean; recursive?: boolean; signal: AbortSignal },
    ac: AbortController,
  ): void {
    // Fire notify for the rename event itself
    this.scheduleNotify()

    // Remove the old controller from our list
    const idx = this.watchers.indexOf(ac)
    if (idx !== -1) this.watchers.splice(idx, 1)
    ac.abort()

    // Re-establish after 500ms delay
    const gen = this.generation
    setTimeout(() => {
      if (gen !== this.generation) return
      const newAc = new AbortController()
      this.watchers.push(newAc)
      this.startWatch(target, { ...opts, signal: newAc.signal }, newAc)
    }, 500)
  }

  private scheduleNotify(): void {
    if (this.debounceTimer) clearTimeout(this.debounceTimer)
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null
      try {
        const win = this.getWindow()
        if (win && !win.isDestroyed()) {
          win.webContents.send(IPC.PINE_GIT_HEAD_CHANGED)
        }
      } catch {
        // Window may be destroyed
      }
    }, 300)
  }
}
