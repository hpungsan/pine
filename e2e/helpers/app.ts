import { _electron as electron } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'
import { mkdtemp, mkdir, rm } from 'fs/promises'
import { join, resolve } from 'path'
import { tmpdir } from 'os'

/** Repo root — two levels up from e2e/helpers/ */
const REPO_ROOT = resolve(__dirname, '..', '..')

export interface PineApp {
  electronApp: ElectronApplication
  page: Page
  stateDir: string
  tmpDir: string
  cleanup: () => Promise<void>
}

export interface LaunchOpts {
  stateDir?: string   // reuse existing state dir
  tmpDir?: string     // reuse existing tmp dir
}

/** Launch Pine with isolated state and tmp dirs */
export async function launchPine(opts?: LaunchOpts): Promise<PineApp> {
  if ((opts?.stateDir && !opts?.tmpDir) || (!opts?.stateDir && opts?.tmpDir)) {
    throw new Error('launchPine: stateDir and tmpDir must both be provided or both omitted')
  }
  const ownsDir = !opts?.stateDir

  let root: string
  let stateDir: string
  let tmpDir: string

  if (opts?.stateDir && opts?.tmpDir) {
    stateDir = opts.stateDir
    tmpDir = opts.tmpDir
    root = resolve(stateDir, '..')
  } else {
    root = await mkdtemp(join(tmpdir(), 'pine-e2e-'))
    stateDir = join(root, 'state')
    tmpDir = join(root, 'tmp')
    await mkdir(stateDir, { recursive: true })
    await mkdir(tmpDir, { recursive: true })
  }

  // Playwright's Electron harness requires Electron *not* to run in Node mode.
  // Some environments set this globally (e.g. for CLI tooling), so strip it.
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE

  // Linux CI: chrome-sandbox requires root-owned SUID binary (mode 4755) which
  // isn't available in unprivileged CI runners. Disable sandbox there.
  const extraArgs = process.platform === 'linux' ? ['--no-sandbox'] : []

  const electronApp = await electron.launch({
    args: [...extraArgs, resolve(REPO_ROOT, 'out/main/index.js')],
    env: {
      ...env,
      CI_TEST: '1',
      PINE_STATE_DIR: stateDir,
      PINE_TMP_DIR: tmpDir,
      ELECTRON_DISABLE_GPU: '1',
    },
  })

  const page = await electronApp.firstWindow()

  // Wait for React to mount
  await page.waitForSelector('#root', { timeout: 15_000 })

  // Wait for store to be exposed
  await page.waitForFunction(() => !!(window as any).__store, null, {
    timeout: 10_000,
  })

  return {
    electronApp,
    page,
    stateDir,
    tmpDir,
    cleanup: async () => {
      await electronApp.close().catch(() => {})
      if (ownsDir) await rm(root, { recursive: true, force: true })
    },
  }
}
