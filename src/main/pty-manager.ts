import * as pty from 'node-pty'
import { WebContents } from 'electron'
import { IPC } from '../shared/ipc-channels'

interface PtyInstance {
  process: pty.IPty
  webContents: WebContents
  cols: number
  rows: number
}

export class PtyManager {
  private ptys = new Map<string, PtyInstance>()
  private nextId = 0

  create(workingDir: string, webContents: WebContents, command?: string[]): string {
    const id = `pty-${++this.nextId}`

    let file: string
    let args: string[]
    if (command && command.length > 0) {
      file = command[0]
      args = command.slice(1)
    } else {
      file = process.env.SHELL || '/bin/zsh'
      args = []
    }

    // Strip CLAUDECODE so agents spawned from within a claude session don't
    // hit "nested sessions" detection. Spread process.env, then delete.
    const env: Record<string, string> = {
      ...process.env,
      TERM: 'xterm-256color',
      COLORTERM: 'truecolor',
    } as Record<string, string>
    delete env.CLAUDECODE

    const proc = pty.spawn(file, args, {
      name: 'xterm-256color',
      cols: 80,
      rows: 24,
      cwd: workingDir,
      env,
    })

    const instance: PtyInstance = {
      process: proc,
      webContents,
      cols: 80,
      rows: 24,
    }

    proc.onData((data) => {
      if (!instance.webContents.isDestroyed()) {
        instance.webContents.send(`${IPC.PTY_DATA}:${id}`, data)
      }
    })

    proc.onExit(({ exitCode }) => {
      if (!instance.webContents.isDestroyed()) {
        instance.webContents.send(`${IPC.PTY_EXIT}:${id}`, exitCode)
      }
      this.ptys.delete(id)
    })

    this.ptys.set(id, instance)
    return id
  }

  write(ptyId: string, data: string): void {
    this.ptys.get(ptyId)?.process.write(data)
  }

  resize(ptyId: string, cols: number, rows: number): void {
    const instance = this.ptys.get(ptyId)
    if (instance) {
      instance.cols = cols
      instance.rows = rows
      instance.process.resize(cols, rows)
    }
  }

  destroy(ptyId: string): void {
    const instance = this.ptys.get(ptyId)
    if (!instance) return

    // SIGHUP first, SIGKILL after 3s. Don't delete from map here —
    // proc.onExit handles cleanup so we never kill a recycled PID.
    try { instance.process.kill('SIGHUP') } catch {}

    const proc = instance.process
    setTimeout(() => {
      // Only kill if this PTY is still in our map (not yet exited)
      if (this.ptys.has(ptyId)) {
        try { proc.kill('SIGKILL') } catch {}
      }
    }, 3000)
  }

  reattach(ptyId: string, webContents: WebContents): boolean {
    const instance = this.ptys.get(ptyId)
    if (!instance) return false
    instance.webContents = webContents
    try { process.kill(instance.process.pid, 'SIGWINCH') } catch {}
    return true
  }

  list(): string[] {
    return Array.from(this.ptys.keys())
  }

  destroyAll(): void {
    // App is quitting — SIGKILL immediately. The graceful SIGHUP→3s→SIGKILL
    // timeout in destroy() won't fire because Electron exits first, leaving
    // orphaned processes that block session IDs on next launch.
    for (const [, instance] of this.ptys) {
      try { instance.process.kill('SIGKILL') } catch {}
    }
    this.ptys.clear()
  }
}
