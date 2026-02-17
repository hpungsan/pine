import { mkdtemp, rm, realpath } from 'fs/promises'
import { join } from 'path'
import { tmpdir } from 'os'
import { execFile } from 'child_process'
import { promisify } from 'util'

const exec = promisify(execFile)

export interface TempGitRepo {
  path: string
  git(...args: string[]): Promise<string>
  cleanup: () => Promise<void>
}

export interface TempDir {
  path: string
  cleanup: () => Promise<void>
}

/** Create a temp git repo with an initial commit */
export async function createTempGitRepo(): Promise<TempGitRepo> {
  // Resolve real path to avoid macOS /var -> /private/var symlink mismatches
  const rawDir = await mkdtemp(join(tmpdir(), 'pine-e2e-repo-'))
  const dir = await realpath(rawDir)
  await exec('git', ['init', '-b', 'main'], { cwd: dir })
  await exec('git', ['config', 'user.email', 'test@test.com'], { cwd: dir })
  await exec('git', ['config', 'user.name', 'Test'], { cwd: dir })
  await exec('git', ['commit', '--allow-empty', '-m', 'init'], { cwd: dir })
  return {
    path: dir,
    git: async (...args: string[]) => {
      const { stdout } = await exec('git', args, { cwd: dir })
      return stdout.trim()
    },
    cleanup: () => rm(dir, { recursive: true, force: true }),
  }
}

/** Create a temp non-git directory */
export async function createTempDir(): Promise<TempDir> {
  // Resolve real path to avoid macOS /var -> /private/var symlink mismatches
  const rawDir = await mkdtemp(join(tmpdir(), 'pine-e2e-dir-'))
  const dir = await realpath(rawDir)
  return {
    path: dir,
    cleanup: () => rm(dir, { recursive: true, force: true }),
  }
}
