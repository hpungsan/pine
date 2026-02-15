import { describe, expect, test } from 'bun:test'
import { friendlyGitError, sanitizeWorktreeName, sanitizeBranchName } from '../git-service'

describe('sanitizeWorktreeName', () => {
  test('lowercases and strips special chars', () => {
    expect(sanitizeWorktreeName('My Feature!')).toBe('my-feature')
  })

  test('collapses consecutive dashes', () => {
    expect(sanitizeWorktreeName('a---b')).toBe('a-b')
  })

  test('strips leading/trailing dashes and underscores', () => {
    expect(sanitizeWorktreeName('--hello--')).toBe('hello')
    expect(sanitizeWorktreeName('__hello__')).toBe('hello')
  })

  test('truncates to 80 chars', () => {
    const long = 'a'.repeat(100)
    expect(sanitizeWorktreeName(long).length).toBe(80)
  })

  test('returns "workspace" for empty input', () => {
    expect(sanitizeWorktreeName('')).toBe('workspace')
    expect(sanitizeWorktreeName('   ')).toBe('workspace')
    expect(sanitizeWorktreeName('!!!')).toBe('workspace')
  })

  test('preserves numbers and hyphens', () => {
    expect(sanitizeWorktreeName('fix-123')).toBe('fix-123')
  })

  test('replaces spaces with dashes', () => {
    expect(sanitizeWorktreeName('my new workspace')).toBe('my-new-workspace')
  })
})

describe('sanitizeBranchName', () => {
  test('replaces spaces with dashes', () => {
    expect(sanitizeBranchName('my branch')).toBe('my-branch')
  })

  test('replaces consecutive dots with dash', () => {
    expect(sanitizeBranchName('a..b')).toBe('a-b')
  })

  test('strips control characters', () => {
    expect(sanitizeBranchName('a\x00b\x1fc')).toBe('a-b-c')
  })

  test('strips git-forbidden characters', () => {
    expect(sanitizeBranchName('a~b^c:d?e*f[g]h\\i')).toBe('a-b-c-d-e-f-g-h-i')
  })

  test('collapses double slashes', () => {
    expect(sanitizeBranchName('a//b')).toBe('a/b')
  })

  test('prevents /. in paths', () => {
    expect(sanitizeBranchName('a/.b')).toBe('a/-b')
  })

  test('prevents @{ sequence', () => {
    expect(sanitizeBranchName('a@{b')).toBe('a-b')
  })

  test('replaces .lock before slash or end', () => {
    expect(sanitizeBranchName('a.lock')).toBe('a-lock')
    expect(sanitizeBranchName('a.lock/b')).toBe('a-lock/b')
  })

  test('strips leading dots, dashes, slashes', () => {
    expect(sanitizeBranchName('.feature')).toBe('feature')
    expect(sanitizeBranchName('-feature')).toBe('feature')
    expect(sanitizeBranchName('/feature')).toBe('feature')
  })

  test('strips trailing dots, dashes, slashes', () => {
    expect(sanitizeBranchName('feature.')).toBe('feature')
    expect(sanitizeBranchName('feature-')).toBe('feature')
    expect(sanitizeBranchName('feature/')).toBe('feature')
  })

  test('handles normal branch names unchanged', () => {
    expect(sanitizeBranchName('feature/my-branch')).toBe('feature/my-branch')
    expect(sanitizeBranchName('fix-123')).toBe('fix-123')
  })
})

describe('friendlyGitError', () => {
  test('returns fallback when no stderr', () => {
    expect(friendlyGitError(new Error('oops'), 'Something failed')).toBe('Something failed')
  })

  test('returns fallback for non-object error', () => {
    expect(friendlyGitError('string error', 'fallback')).toBe('fallback')
    expect(friendlyGitError(null, 'fallback')).toBe('fallback')
  })

  test('detects BRANCH_CHECKED_OUT', () => {
    const err = { stderr: "fatal: 'main' is already checked out at '/foo/bar'" }
    expect(friendlyGitError(err, 'fail')).toBe('BRANCH_CHECKED_OUT')
  })

  test('detects BRANCH_CHECKED_OUT with "used by worktree"', () => {
    const err = { stderr: "fatal: 'main' is already used by worktree at '/foo/bar'" }
    expect(friendlyGitError(err, 'fail')).toBe('BRANCH_CHECKED_OUT')
  })

  test('detects invalid reference with branch name', () => {
    const err = { stderr: 'fatal: invalid reference: my-branch' }
    expect(friendlyGitError(err, 'fail')).toBe('Branch "my-branch" not found')
  })

  test('detects BRANCH_ALREADY_EXISTS', () => {
    const err = { stderr: "fatal: a branch named 'foo' already exists" }
    expect(friendlyGitError(err, 'fail')).toBe('BRANCH_ALREADY_EXISTS')
  })

  test('detects WORKTREE_PATH_EXISTS', () => {
    const err = { stderr: "fatal: '/path/to/wt' already exists" }
    expect(friendlyGitError(err, 'fail')).toBe('WORKTREE_PATH_EXISTS')
  })

  test('detects WORKTREE_DIRTY', () => {
    const err = { stderr: "fatal: '/path/to/wt' contains modified or untracked files, use --force to delete it" }
    expect(friendlyGitError(err, 'fail')).toBe('WORKTREE_DIRTY')
  })

  test('detects not a git repository', () => {
    const err = { stderr: 'fatal: not a git repository (or any parent up to mount point /)' }
    expect(friendlyGitError(err, 'fail')).toBe('Not a git repository')
  })

  test('extracts fatal message as fallback', () => {
    const err = { stderr: 'fatal: some unknown git error' }
    expect(friendlyGitError(err, 'fail')).toBe('some unknown git error')
  })

  test('returns fallback for empty stderr', () => {
    const err = { stderr: '' }
    expect(friendlyGitError(err, 'fallback')).toBe('fallback')
  })
})
