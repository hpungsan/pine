import { execFile } from 'child_process'

function git(args: string[], cwd: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile('git', args, { cwd }, (err, stdout) => {
      if (err) reject(err)
      else resolve(stdout.trim())
    })
  })
}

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
}
