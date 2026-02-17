import { readdir, unlink } from 'fs/promises'
import type { BrowserWindow } from 'electron'
import { IPC } from '../shared/ipc-channels'

const TMP_BASE = process.env.PINE_TMP_DIR || '/tmp'
const ACTIVITY_DIR = `${TMP_BASE}/pine-activity`
const NOTIFY_DIR = `${TMP_BASE}/pine-notify`

export class StatusWatcher {
  private interval: ReturnType<typeof setInterval> | null = null
  private polling = false
  private previousActive = new Set<string>()
  private getWindow: () => BrowserWindow | null

  constructor(getWindow: () => BrowserWindow | null) {
    this.getWindow = getWindow
  }

  start(): void {
    if (this.interval) return
    this.interval = setInterval(() => this.poll(), 500)
  }

  stop(): void {
    if (this.interval) {
      clearInterval(this.interval)
      this.interval = null
    }
  }

  async cleanup(): Promise<void> {
    for (const dir of [ACTIVITY_DIR, NOTIFY_DIR]) {
      try {
        const entries = await readdir(dir)
        for (const entry of entries) {
          await unlink(`${dir}/${entry}`).catch(() => {})
        }
      } catch {
        // Dir may not exist
      }
    }
  }

  private async poll(): Promise<void> {
    if (this.polling) return
    this.polling = true
    try {
      const win = this.getWindow()
      if (!win || win.isDestroyed()) return

      // Read activity dir
      let activeIds: string[] = []
      try {
        activeIds = await readdir(ACTIVITY_DIR)
      } catch {
        // Dir may not exist
      }

      // Read notify dir and consume files
      let notifyIds: string[] = []
      try {
        const entries = await readdir(NOTIFY_DIR)
        // Filter out tmp files (start with '.')
        notifyIds = entries.filter((e) => !e.startsWith('.'))
        // Consume notification files
        for (const id of notifyIds) {
          await unlink(`${NOTIFY_DIR}/${id}`).catch(() => {})
        }
      } catch {
        // Dir may not exist
      }

      // Send activity update if changed
      const activeSet = new Set(activeIds)
      if (!setsEqual(activeSet, this.previousActive)) {
        this.previousActive = activeSet
        win.webContents.send(IPC.PINE_ACTIVITY_UPDATE, activeIds)
      }

      // Send individual notify events
      for (const id of notifyIds) {
        win.webContents.send(IPC.PINE_AGENT_NOTIFY, id)
      }
    } catch {
      // Window may be destroyed between isDestroyed() check and send()
    } finally {
      this.polling = false
    }
  }
}

function setsEqual(a: Set<string>, b: Set<string>): boolean {
  if (a.size !== b.size) return false
  for (const item of a) {
    if (!b.has(item)) return false
  }
  return true
}
