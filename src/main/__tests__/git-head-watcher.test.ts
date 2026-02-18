import { describe, expect, test } from 'bun:test'
import { mkdtemp, mkdir, writeFile, rm } from 'fs/promises'
import { join } from 'path'
import { tmpdir } from 'os'
import { resolveHeadPath } from '../git-head-watcher'

describe('resolveHeadPath', () => {
  test('normal repo (.git is directory) → returns .git/HEAD', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ghw-test-'))
    try {
      await mkdir(join(dir, '.git'))
      await writeFile(join(dir, '.git', 'HEAD'), 'ref: refs/heads/main\n')
      const result = await resolveHeadPath(dir)
      expect(result).toBe(join(dir, '.git', 'HEAD'))
    } finally {
      await rm(dir, { recursive: true })
    }
  })

  test('worktree (.git file with absolute gitdir) → returns resolved HEAD', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ghw-test-'))
    try {
      const gitdir = join(dir, 'actual-gitdir')
      await mkdir(gitdir)
      await writeFile(join(gitdir, 'HEAD'), 'ref: refs/heads/feature\n')
      await writeFile(join(dir, '.git'), `gitdir: ${gitdir}\n`)
      const result = await resolveHeadPath(dir)
      expect(result).toBe(join(gitdir, 'HEAD'))
    } finally {
      await rm(dir, { recursive: true })
    }
  })

  test('worktree with relative gitdir → correctly resolved via path.resolve', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ghw-test-'))
    try {
      const gitdir = join(dir, 'rel', 'gitdir')
      await mkdir(gitdir, { recursive: true })
      await writeFile(join(gitdir, 'HEAD'), 'ref: refs/heads/feature\n')
      await writeFile(join(dir, '.git'), 'gitdir: rel/gitdir\n')
      const result = await resolveHeadPath(dir)
      expect(result).toBe(join(dir, 'rel', 'gitdir', 'HEAD'))
    } finally {
      await rm(dir, { recursive: true })
    }
  })

  test('non-git directory (no .git) → null', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ghw-test-'))
    try {
      const result = await resolveHeadPath(dir)
      expect(result).toBeNull()
    } finally {
      await rm(dir, { recursive: true })
    }
  })

  test('malformed .git file (no gitdir: line) → null', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ghw-test-'))
    try {
      await writeFile(join(dir, '.git'), 'not a valid gitdir reference\n')
      const result = await resolveHeadPath(dir)
      expect(result).toBeNull()
    } finally {
      await rm(dir, { recursive: true })
    }
  })
})
