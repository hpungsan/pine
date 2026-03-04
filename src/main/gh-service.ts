import { execFile } from 'child_process'
import type { GhRepo } from '../shared/gh-types'

function gh(args: string[], timeout = 15_000): Promise<string> {
  return new Promise((res, rej) => {
    execFile('gh', args, { timeout, maxBuffer: 10 * 1024 * 1024 }, (err, stdout) => {
      if (err) rej(err)
      else res(stdout.trim())
    })
  })
}

export class GhService {
  async ghAvailable(): Promise<boolean> {
    try {
      await gh(['auth', 'status'], 5_000)
      return true
    } catch {
      return false
    }
  }

  async ghListRepos(): Promise<GhRepo[]> {
    try {
      const out = await gh([
        'repo', 'list',
        '--json', 'name,nameWithOwner,url,sshUrl,description,updatedAt,isPrivate',
        '--limit', '100',
      ])
      return JSON.parse(out) as GhRepo[]
    } catch {
      return []
    }
  }
}
