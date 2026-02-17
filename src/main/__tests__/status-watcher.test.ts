import { describe, test, expect, beforeEach, afterEach } from 'bun:test'
import { mkdir, writeFile, rm } from 'fs/promises'
import { join } from 'path'
import { StatusWatcher } from '../status-watcher'

const ACTIVITY_DIR = '/tmp/pine-activity'
const NOTIFY_DIR = '/tmp/pine-notify'

// Minimal BrowserWindow stub
function makeWindow() {
  const sent: Array<{ channel: string; args: unknown[] }> = []
  const win = {
    isDestroyed: () => false,
    webContents: {
      send: (channel: string, ...args: unknown[]) => {
        sent.push({ channel, args })
      },
    },
  }
  return { win, sent }
}

async function ensureDirs() {
  await mkdir(ACTIVITY_DIR, { recursive: true })
  await mkdir(NOTIFY_DIR, { recursive: true })
}

async function cleanDirs() {
  await rm(ACTIVITY_DIR, { recursive: true, force: true })
  await rm(NOTIFY_DIR, { recursive: true, force: true })
}

describe('StatusWatcher', () => {
  let watcher: StatusWatcher

  beforeEach(async () => {
    await cleanDirs()
    await ensureDirs()
  })

  afterEach(async () => {
    watcher?.stop()
    await cleanDirs()
  })

  test('poll delivers activity and notify events', async () => {
    const { win, sent } = makeWindow()
    watcher = new StatusWatcher(() => win as unknown as Electron.BrowserWindow)

    // Place an activity marker and a notify marker
    await writeFile(join(ACTIVITY_DIR, 'agent-1'), '')
    await writeFile(join(NOTIFY_DIR, 'agent-2'), '')

    // Invoke poll directly (it's private, but accessible at runtime)
    await (watcher as any).poll()

    const activityMsgs = sent.filter((m) => m.channel === 'pine:activity-update')
    const notifyMsgs = sent.filter((m) => m.channel === 'pine:agent-notify')

    expect(activityMsgs).toHaveLength(1)
    expect(activityMsgs[0].args[0]).toEqual(['agent-1'])

    expect(notifyMsgs).toHaveLength(1)
    expect(notifyMsgs[0].args[0]).toBe('agent-2')
  })

  test('in-flight guard prevents overlapping polls', async () => {
    const { win, sent } = makeWindow()
    watcher = new StatusWatcher(() => win as unknown as Electron.BrowserWindow)

    await writeFile(join(NOTIFY_DIR, 'agent-1'), '')

    // Launch two polls concurrently — second should be skipped
    const p1 = (watcher as any).poll()
    const p2 = (watcher as any).poll()
    await Promise.all([p1, p2])

    const notifyMsgs = sent.filter((m) => m.channel === 'pine:agent-notify')
    expect(notifyMsgs).toHaveLength(1)
  })

  test('polling flag resets after null window early return', async () => {
    const watcher2 = new StatusWatcher(() => null)

    await (watcher2 as any).poll()
    expect((watcher2 as any).polling).toBe(false)

    // Should be callable again
    await (watcher2 as any).poll()
    expect((watcher2 as any).polling).toBe(false)
  })

  test('polling flag resets after webContents.send throws', async () => {
    const win = {
      isDestroyed: () => false,
      webContents: {
        send: () => { throw new Error('Window destroyed') },
      },
    }
    const watcher2 = new StatusWatcher(() => win as unknown as Electron.BrowserWindow)

    // Ensure activity dir has a file so setsEqual fails and send() is called
    await writeFile(join(ACTIVITY_DIR, 'agent-1'), '')

    // poll() should throw internally but finally resets the flag
    await (watcher2 as any).poll().catch(() => {})
    expect((watcher2 as any).polling).toBe(false)
  })

  test('cleanup removes all markers', async () => {
    const { win } = makeWindow()
    watcher = new StatusWatcher(() => win as unknown as Electron.BrowserWindow)

    await writeFile(join(ACTIVITY_DIR, 'agent-1'), '')
    await writeFile(join(NOTIFY_DIR, 'agent-2'), '')

    await watcher.cleanup()

    const { readdir } = await import('fs/promises')
    const activityEntries = await readdir(ACTIVITY_DIR)
    const notifyEntries = await readdir(NOTIFY_DIR)

    expect(activityEntries).toHaveLength(0)
    expect(notifyEntries).toHaveLength(0)
  })

  test('activity dedup only sends on change', async () => {
    const { win, sent } = makeWindow()
    watcher = new StatusWatcher(() => win as unknown as Electron.BrowserWindow)

    await writeFile(join(ACTIVITY_DIR, 'agent-1'), '')

    await (watcher as any).poll()
    await (watcher as any).poll()

    const activityMsgs = sent.filter((m) => m.channel === 'pine:activity-update')
    // First poll sends, second poll sees same set → no send
    expect(activityMsgs).toHaveLength(1)
  })
})
