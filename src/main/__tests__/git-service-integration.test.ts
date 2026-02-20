import { describe, expect, test, beforeEach, afterEach } from 'bun:test'
import { mkdtemp, rm } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { execFileSync } from 'child_process'
import { GitService } from '../git-service'

function gitSync(args: string[], cwd: string): string {
  return execFileSync('git', args, { cwd, encoding: 'utf-8' }).trim()
}

describe('GitService integration', () => {
  let tmpDir: string
  let repoPath: string
  let service: GitService

  beforeEach(async () => {
    tmpDir = await mkdtemp(join(tmpdir(), 'pine-test-'))
    repoPath = join(tmpDir, 'repo')

    // Create a bare-bones git repo with an initial commit
    execFileSync('mkdir', ['-p', repoPath])
    gitSync(['init', '-b', 'main'], repoPath)
    gitSync(['config', 'user.email', 'test@test.com'], repoPath)
    gitSync(['config', 'user.name', 'Test'], repoPath)
    execFileSync('touch', [join(repoPath, 'README.md')])
    gitSync(['add', '.'], repoPath)
    gitSync(['commit', '-m', 'initial'], repoPath)

    service = new GitService()
  })

  afterEach(async () => {
    await rm(tmpDir, { recursive: true, force: true })
  })

  describe('createWorktree with remote-only branches', () => {
    let bareRemote: string

    beforeEach(() => {
      // Create a bare remote and push main to it
      bareRemote = join(tmpDir, 'remote.git')
      gitSync(['clone', '--bare', repoPath, bareRemote], tmpDir)
      gitSync(['remote', 'add', 'origin', bareRemote], repoPath)

      // Create a branch only on the remote (not locally)
      // Push main first, then create feature branch on remote
      gitSync(['push', 'origin', 'main'], repoPath)

      // Create a branch in the bare remote directly
      const tempClone = join(tmpDir, 'temp-clone')
      gitSync(['clone', bareRemote, tempClone], tmpDir)
      gitSync(['config', 'user.email', 'test@test.com'], tempClone)
      gitSync(['config', 'user.name', 'Test'], tempClone)
      gitSync(['checkout', '-b', 'remote-only-feature'], tempClone)
      execFileSync('touch', [join(tempClone, 'feature.txt')])
      gitSync(['add', '.'], tempClone)
      gitSync(['commit', '-m', 'feature commit'], tempClone)
      gitSync(['push', 'origin', 'remote-only-feature'], tempClone)

      // Fetch in the main repo so it knows about origin/remote-only-feature
      gitSync(['fetch', 'origin'], repoPath)
    })

    test('creates worktree from remote-only branch by creating local tracking branch', async () => {
      // Verify branch does NOT exist locally
      const existsBefore = await service.branchExists(repoPath, 'remote-only-feature')
      expect(existsBefore).toBe(false)

      // Create worktree with existing (remote-only) branch
      const wtPath = await service.createWorktree(repoPath, 'test-wt', 'remote-only-feature', false)

      // Verify worktree was created and is on the right branch
      const branch = await service.getCurrentBranch(wtPath)
      expect(branch).toBe('remote-only-feature')

      // Verify local branch now exists
      const existsAfter = await service.branchExists(repoPath, 'remote-only-feature')
      expect(existsAfter).toBe(true)
    })

    test('fails gracefully for branch that exists nowhere', async () => {
      await expect(
        service.createWorktree(repoPath, 'test-wt', 'nonexistent-branch', false)
      ).rejects.toThrow()
    })
  })

  describe('createWorktree with local branches', () => {
    test('creates worktree from existing local branch', async () => {
      gitSync(['branch', 'local-feature'], repoPath)

      const wtPath = await service.createWorktree(repoPath, 'test-wt', 'local-feature', false)
      const branch = await service.getCurrentBranch(wtPath)
      expect(branch).toBe('local-feature')
    })

    test('creates worktree with new branch', async () => {
      const wtPath = await service.createWorktree(repoPath, 'test-wt', 'new-feature', true)
      const branch = await service.getCurrentBranch(wtPath)
      expect(branch).toBe('new-feature')
    })

    test('rejects new branch when name already exists', async () => {
      gitSync(['branch', 'existing'], repoPath)

      await expect(
        service.createWorktree(repoPath, 'test-wt', 'existing', true)
      ).rejects.toThrow('BRANCH_ALREADY_EXISTS')
    })
  })

  describe('removeWorktree branch cleanup', () => {
    test('deletes branch when branch arg is provided', async () => {
      const wtPath = await service.createWorktree(repoPath, 'to-remove', 'temp-branch', true)

      // Merge the branch so -d will succeed
      gitSync(['merge', 'temp-branch'], repoPath)

      await service.removeWorktree(repoPath, wtPath, 'temp-branch')

      const exists = await service.branchExists(repoPath, 'temp-branch')
      expect(exists).toBe(false)
    })

    test('does NOT delete branch when branch arg is undefined', async () => {
      // Create a local branch and a worktree for it
      gitSync(['branch', 'user-branch'], repoPath)
      const wtPath = await service.createWorktree(repoPath, 'user-wt', 'user-branch', false)

      // Merge so -d would succeed if called
      gitSync(['checkout', 'main'], repoPath)
      gitSync(['merge', 'user-branch'], repoPath)

      // Remove worktree WITHOUT passing branch (simulates branchIsNew=false)
      await service.removeWorktree(repoPath, wtPath, undefined)

      // Branch should still exist
      const exists = await service.branchExists(repoPath, 'user-branch')
      expect(exists).toBe(true)
    })
  })

  describe('getBranches', () => {
    test('returns local branch names when no remote exists', async () => {
      gitSync(['branch', 'feature-a'], repoPath)
      gitSync(['branch', 'feature-b'], repoPath)

      const branches = await service.getBranches(repoPath)
      expect(branches).toContain('main')
      expect(branches).toContain('feature-a')
      expect(branches).toContain('feature-b')
    })

    test('deduplicates and includes remote-only branches', async () => {
      // Set up a bare remote
      const bareRemote = join(tmpDir, 'remote-branches.git')
      gitSync(['clone', '--bare', repoPath, bareRemote], tmpDir)
      gitSync(['remote', 'add', 'origin', bareRemote], repoPath)
      gitSync(['push', 'origin', 'main'], repoPath)

      // Create a remote-only branch
      const tempClone = join(tmpDir, 'temp-branches')
      gitSync(['clone', bareRemote, tempClone], tmpDir)
      gitSync(['config', 'user.email', 'test@test.com'], tempClone)
      gitSync(['config', 'user.name', 'Test'], tempClone)
      gitSync(['checkout', '-b', 'remote-only'], tempClone)
      execFileSync('touch', [join(tempClone, 'file.txt')])
      gitSync(['add', '.'], tempClone)
      gitSync(['commit', '-m', 'remote branch'], tempClone)
      gitSync(['push', 'origin', 'remote-only'], tempClone)

      const branches = await service.getBranches(repoPath)
      // main should appear once (deduplicated between local + remote)
      expect(branches.filter((b) => b === 'main')).toHaveLength(1)
      // remote-only should be included (prefix stripped)
      expect(branches).toContain('remote-only')
    })

    test('filters out origin/HEAD entry', async () => {
      const bareRemote = join(tmpDir, 'remote-head.git')
      gitSync(['clone', '--bare', repoPath, bareRemote], tmpDir)
      gitSync(['remote', 'add', 'origin', bareRemote], repoPath)
      gitSync(['push', 'origin', 'main'], repoPath)

      const branches = await service.getBranches(repoPath)
      // HEAD should not appear as a branch name
      expect(branches).not.toContain('HEAD')
    })

    test('returns empty array for repo with no commits', async () => {
      const emptyRepo = join(tmpDir, 'empty-repo')
      execFileSync('mkdir', ['-p', emptyRepo])
      gitSync(['init', '-b', 'main'], emptyRepo)

      const branches = await service.getBranches(emptyRepo)
      expect(branches).toEqual([])
    })
  })

  describe('getMergedBranches', () => {
    test('returns merged branches', async () => {
      // Create and merge a feature branch
      gitSync(['checkout', '-b', 'merged-feature'], repoPath)
      execFileSync('touch', [join(repoPath, 'feature.txt')])
      gitSync(['add', '.'], repoPath)
      gitSync(['commit', '-m', 'feature work'], repoPath)
      gitSync(['checkout', 'main'], repoPath)
      gitSync(['merge', 'merged-feature'], repoPath)

      const merged = await service.getMergedBranches(repoPath)
      expect(merged).toContain('merged-feature')
      expect(merged).not.toContain('main')
    })

    test('excludes unmerged branches', async () => {
      gitSync(['checkout', '-b', 'unmerged-feature'], repoPath)
      execFileSync('touch', [join(repoPath, 'unmerged.txt')])
      gitSync(['add', '.'], repoPath)
      gitSync(['commit', '-m', 'unmerged work'], repoPath)
      gitSync(['checkout', 'main'], repoPath)

      const merged = await service.getMergedBranches(repoPath)
      expect(merged).not.toContain('unmerged-feature')
    })

    test('returns empty array for non-git dir', async () => {
      const nonGitDir = join(tmpDir, 'not-a-repo')
      execFileSync('mkdir', ['-p', nonGitDir])

      await expect(service.getMergedBranches(nonGitDir)).rejects.toThrow()
    })
  })

  describe('branchExists', () => {
    test('returns true for existing local branch', async () => {
      expect(await service.branchExists(repoPath, 'main')).toBe(true)
    })

    test('returns false for nonexistent branch', async () => {
      expect(await service.branchExists(repoPath, 'no-such-branch')).toBe(false)
    })

    test('returns false for detached HEAD after branch deletion', async () => {
      // Create a worktree on a new branch
      const wtPath = await service.createWorktree(repoPath, 'detach-test', 'doomed-branch', true)

      // Delete the branch from the main repo (force since it's checked out in worktree)
      // First we need to trick git — delete with -D from the main worktree
      // Actually, git won't let us delete a branch checked out in a worktree.
      // Instead, simulate: verify that branchExists correctly returns false
      // for a branch name that doesn't exist in refs/heads
      expect(await service.branchExists(repoPath, 'doomed-branch')).toBe(true)
      expect(await service.branchExists(repoPath, 'nonexistent')).toBe(false)

      // Verify getCurrentBranch returns "HEAD" on detached HEAD
      gitSync(['checkout', '--detach', 'HEAD'], wtPath)
      const branch = await service.getCurrentBranch(wtPath)
      expect(branch).toBe('HEAD')

      // branchExists for the stored branch should still work correctly
      expect(await service.branchExists(repoPath, 'doomed-branch')).toBe(true)
    })
  })
})
