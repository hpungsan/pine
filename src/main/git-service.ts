import { execFile } from 'child_process'
import { existsSync } from 'fs'
import { copyFile, readdir } from 'fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'path'
import { looksLikeGitUrl, repoNameFromUrl } from '../shared/url-utils'

function git(args: string[], cwd: string): Promise<string> {
  return new Promise((res, rej) => {
    execFile('git', args, { cwd, maxBuffer: 10 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        ;(err as Error & { stderr?: string }).stderr = stderr
        rej(err)
      } else res(stdout.trim())
    })
  })
}

// ── Utility functions (exported for testing) ──

export function friendlyGitError(err: unknown, fallback: string): string {
  const stderr =
    typeof err === 'object' && err !== null && 'stderr' in err
      ? String((err as { stderr?: unknown }).stderr ?? '')
      : undefined
  if (!stderr) return fallback

  const alreadyUsed = stderr.match(/fatal: '([^']+)' is already (?:checked out|used by worktree) at '([^']+)'/)
  if (alreadyUsed) return 'BRANCH_CHECKED_OUT'

  if (stderr.includes('invalid reference')) {
    const ref = stderr.match(/invalid reference: (.+)/)?.[1]?.trim()
    return ref ? `Branch "${ref}" not found` : 'Branch not found'
  }

  if (stderr.includes('a branch named')) return 'BRANCH_ALREADY_EXISTS'
  if (stderr.includes('already exists')) return 'WORKTREE_PATH_EXISTS'
  if (stderr.includes('contains modified or untracked files')) return 'WORKTREE_DIRTY'
  if (stderr.includes('not a git repository')) return 'Not a git repository'

  const fatal = stderr.match(/fatal: (.+)/)?.[1]?.trim()
  if (fatal) return fatal

  return fallback
}

export function sanitizeWorktreeName(name: string): string {
  const sanitized = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-_]+|[-_]+$/g, '')
    .slice(0, 80)
  return sanitized || 'workspace'
}

export function sanitizeBranchName(name: string): string {
  return name
    .trim()
    .replace(/\s+/g, '-')
    .replace(/\.{2,}/g, '-')
    .replace(/[\x00-\x1f\x7f~^:?*[\]\\]/g, '-')
    .replace(/\/{2,}/g, '/')
    .replace(/\/\./g, '/-')
    .replace(/@\{/g, '-')
    .replace(/\.lock(\/|$)/g, '-lock$1')
    .replace(/^[.\-/]+/, '')
    .replace(/[.\-/]+$/, '')
}

function ensureWithinParent(parentDir: string, candidatePath: string): void {
  const relPath = relative(parentDir, candidatePath)
  if (relPath.startsWith('..') || isAbsolute(relPath)) {
    throw new Error('Invalid workspace name')
  }
}

async function copyEnvFiles(srcRoot: string, destRoot: string): Promise<void> {
  try {
    const entries = await readdir(srcRoot, { withFileTypes: true })
    for (const entry of entries) {
      if (entry.isFile() && entry.name.startsWith('.env')) {
        const dest = join(destRoot, entry.name)
        if (!existsSync(dest)) {
          await copyFile(join(srcRoot, entry.name), dest).catch(() => {})
        }
      }
    }
  } catch {}
}

// ── Git Service ──

export class GitService {
  async isRepo(cwd: string): Promise<boolean> {
    try {
      const result = await git(['rev-parse', '--is-inside-work-tree'], cwd)
      return result === 'true'
    } catch {
      return false
    }
  }

  async getRoot(cwd: string): Promise<string | null> {
    try {
      return await git(['rev-parse', '--show-toplevel'], cwd)
    } catch {
      return null
    }
  }

  async getCurrentBranch(cwd: string): Promise<string> {
    try {
      return await git(['rev-parse', '--abbrev-ref', 'HEAD'], cwd)
    } catch {
      return ''
    }
  }

  async getRemoteUrl(cwd: string): Promise<string | null> {
    try {
      return await git(['remote', 'get-url', 'origin'], cwd)
    } catch {
      return null
    }
  }

  async getBranches(repoPath: string): Promise<string[]> {
    // Prune stale remote tracking refs first
    await git(['fetch', '--prune', 'origin'], repoPath).catch(() => {})

    const [localOut, remoteOut] = await Promise.all([
      git(['branch', '--list', '--format=%(refname:short)'], repoPath),
      git(['branch', '-r', '--format=%(refname:short)'], repoPath).catch(() => ''),
    ])
    const seen = new Set<string>()
    const branches: string[] = []
    for (const name of localOut.split('\n').filter(Boolean)) {
      seen.add(name)
      branches.push(name)
    }
    for (const raw of remoteOut.split('\n').filter(Boolean)) {
      // origin/HEAD becomes just "origin" with --format, skip it
      if (!raw.includes('/')) continue
      const slash = raw.indexOf('/')
      const name = raw.slice(slash + 1)
      if (name === 'HEAD') continue
      if (!seen.has(name)) { seen.add(name); branches.push(name) }
    }
    return branches
  }

  async getDefaultBranch(repoPath: string): Promise<string> {
    const hasOrigin = await this.hasRemote(repoPath, 'origin')
    if (hasOrigin) {
      await git(['remote', 'set-head', 'origin', '--auto'], repoPath).catch(() => {})
      const ref = await git(['symbolic-ref', 'refs/remotes/origin/HEAD'], repoPath).catch(() => '')
      if (ref) return ref.replace('refs/remotes/', '')
      for (const candidate of ['origin/main', 'origin/master']) {
        const exists = await git(['rev-parse', '--verify', `refs/remotes/${candidate}`], repoPath).then(() => true, () => false)
        if (exists) return candidate
      }
    }
    const local = await git(['rev-parse', '--abbrev-ref', 'HEAD'], repoPath).catch(() => '')
    if (local && local !== 'HEAD') return local
    for (const candidate of ['main', 'master']) {
      const exists = await git(['rev-parse', '--verify', `refs/heads/${candidate}`], repoPath).then(() => true, () => false)
      if (exists) return candidate
    }
    return 'main'
  }

  /** Local-only variant — skips `git remote set-head --auto` (no network). Safe for hot paths. */
  async getDefaultBranchLocal(repoPath: string): Promise<string> {
    const ref = await git(['symbolic-ref', 'refs/remotes/origin/HEAD'], repoPath).catch(() => '')
    if (ref) return ref.replace('refs/remotes/', '')
    for (const candidate of ['origin/main', 'origin/master']) {
      const exists = await git(['rev-parse', '--verify', `refs/remotes/${candidate}`], repoPath).then(() => true, () => false)
      if (exists) return candidate
    }
    const local = await git(['rev-parse', '--abbrev-ref', 'HEAD'], repoPath).catch(() => '')
    if (local && local !== 'HEAD') return local
    for (const candidate of ['main', 'master']) {
      const exists = await git(['rev-parse', '--verify', `refs/heads/${candidate}`], repoPath).then(() => true, () => false)
      if (exists) return candidate
    }
    return 'main'
  }

  async branchExists(repoPath: string, branch: string): Promise<boolean> {
    return git(['rev-parse', '--verify', `refs/heads/${branch}`], repoPath).then(() => true, () => false)
  }

  async getMergedBranches(repoPath: string): Promise<string[]> {
    const defaultBranch = await this.getDefaultBranchLocal(repoPath)
    const defaultLocal = defaultBranch.replace(/^origin\//, '')
    const out = await git(['branch', '--merged', defaultBranch, '--format=%(refname:short)'], repoPath)
    return out.split('\n').filter(b => b && b !== defaultLocal)
  }

  async deleteBranch(repoPath: string, branch: string): Promise<void> {
    await git(['branch', '-d', branch], repoPath).catch(() => {})
  }

  async pruneWorktrees(repoPath: string): Promise<void> {
    await git(['worktree', 'prune'], repoPath).catch(() => {})
  }

  async createWorktree(
    repoPath: string,
    name: string,
    branch: string,
    newBranch: boolean,
  ): Promise<string> {
    branch = sanitizeBranchName(branch.trim())
    if (!branch) throw new Error('Branch name is empty after sanitization')

    const parentDir = dirname(repoPath)
    const repoName = basename(repoPath)
    const safeWorktreeName = sanitizeWorktreeName(name)
    const worktreePath = resolve(parentDir, `${repoName}-ws-${safeWorktreeName}`)
    ensureWithinParent(parentDir, worktreePath)

    await this.pruneWorktrees(repoPath)

    const hasOrigin = await this.hasRemote(repoPath, 'origin')
    if (hasOrigin) {
      await git(['fetch', '--prune', 'origin'], repoPath).catch(() => {})
    }

    let baseBranch: string | undefined
    if (newBranch) {
      baseBranch = await this.getDefaultBranch(repoPath)
    }

    if (existsSync(worktreePath)) {
      // If already a registered worktree, reuse it (e.g. removed from Pine but kept on disk)
      const registered = await this.isRegisteredWorktree(repoPath, worktreePath)
      if (registered) {
        // Verify branch matches the request
        const actualBranch = await this.getCurrentBranch(worktreePath).catch(() => '')
        if (actualBranch && actualBranch !== branch) {
          throw new Error(
            `A worktree already exists at this path on branch "${actualBranch}". ` +
            `Remove the existing directory or choose a different workspace name.`
          )
        }
        return worktreePath
      }
      throw new Error('WORKTREE_PATH_EXISTS')
    }

    const branchExistsLocally = await this.branchExists(repoPath, branch)

    if (newBranch && branchExistsLocally) {
      throw new Error('BRANCH_ALREADY_EXISTS')
    }

    // For existing branches that only exist on a remote, create a local tracking branch
    // so we don't rely on git's DWIM behavior (which fails with multiple remotes)
    if (!newBranch && !branchExistsLocally) {
      const remote = await this.findRemoteForBranch(repoPath, branch)
      if (remote) {
        await git(['branch', '--track', branch, `${remote}/${branch}`], repoPath)
      }
      // If no remote ref either, let git worktree add produce its own error
    }

    const args = ['worktree', 'add']
    if (newBranch) {
      args.push('-b', branch, worktreePath)
      if (baseBranch) args.push(baseBranch)
    } else {
      args.push(worktreePath, branch)
    }

    try {
      await git(args, repoPath)
    } catch (err) {
      throw new Error(friendlyGitError(err, 'Failed to create worktree'))
    }

    if (!newBranch) {
      await git(['pull', '--ff-only'], worktreePath).catch(() => {})
    }

    await copyEnvFiles(repoPath, worktreePath)

    return worktreePath
  }

  async removeWorktree(repoPath: string, worktreePath: string, branch?: string, force?: boolean): Promise<void> {
    try {
      const args = ['worktree', 'remove', worktreePath]
      if (force) args.push('--force')
      await git(args, repoPath)
    } catch (err) {
      throw new Error(friendlyGitError(err, 'Failed to remove worktree'))
    }
    // Clean up the local branch (use -d so unmerged branches are preserved)
    if (branch) {
      await git(['branch', '-d', branch], repoPath).catch(() => {})
    }
  }

  /** Find which remote (if any) has a tracking branch for the given name. Returns null if none found. */
  private async findRemoteForBranch(repoPath: string, branch: string): Promise<string | null> {
    const remotesOut = await git(['remote'], repoPath).catch(() => '')
    const remotes = remotesOut.split('\n').filter(Boolean)
    for (const remote of remotes) {
      const exists = await git(
        ['rev-parse', '--verify', `refs/remotes/${remote}/${branch}`], repoPath
      ).then(() => true, () => false)
      if (exists) return remote
    }
    return null
  }

  private async hasRemote(repoPath: string, remoteName: string): Promise<boolean> {
    return git(['remote', 'get-url', remoteName], repoPath).then(() => true, () => false)
  }

  async clone(url: string, parentDir: string): Promise<string> {
    if (!looksLikeGitUrl(url)) {
      throw new Error('Invalid git URL. Must start with https://, http://, git@, or ssh://')
    }
    const repoName = repoNameFromUrl(url)
    if (!repoName) {
      throw new Error('Could not derive repository name from URL')
    }
    const destPath = join(parentDir, repoName)
    ensureWithinParent(parentDir, destPath)
    if (existsSync(destPath)) {
      throw new Error('CLONE_DEST_EXISTS')
    }
    return new Promise((res, rej) => {
      execFile(
        'git',
        ['clone', '--', url, destPath],
        { timeout: 5 * 60 * 1000, maxBuffer: 10 * 1024 * 1024 },
        (err, _stdout, stderr) => {
          if (err) {
            const fatal = stderr?.match(/fatal: (.+)/)?.[1]?.trim()
            rej(new Error(fatal ?? 'Clone failed'))
          } else {
            res(destPath)
          }
        },
      )
    })
  }

  private async isRegisteredWorktree(repoPath: string, worktreePath: string): Promise<boolean> {
    const resolved = resolve(worktreePath)
    const list = await git(['worktree', 'list', '--porcelain'], repoPath).catch(() => '')
    return list.split('\n')
      .filter(l => l.startsWith('worktree '))
      .map(l => l.slice(9))
      .includes(resolved)
  }
}
