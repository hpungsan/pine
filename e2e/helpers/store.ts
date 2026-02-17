import type { Page } from '@playwright/test'

/** Get a serializable snapshot of the full Zustand store state */
export async function getStoreState(page: Page): Promise<Record<string, unknown>> {
  return page.evaluate(() => {
    const store = (window as any).__store
    if (!store) throw new Error('Store not exposed — is CI_TEST=1 set?')
    const state = store.getState()
    // Return only serializable data (strip functions)
    return JSON.parse(JSON.stringify(state))
  })
}

/**
 * Wait for a store property to match an expected value.
 *
 * @param path  - Dot-separated path from state root, e.g. "workspaces.length"
 * @param expected - The value to compare against, or 'notNull' for !== null checks
 */
export async function waitForStore(
  page: Page,
  path: string,
  expected: unknown,
  timeout = 10_000,
): Promise<void> {
  await page.waitForFunction(
    ({ path, expected }: { path: string; expected: unknown }) => {
      const store = (window as any).__store
      if (!store) return false
      let val: any = store.getState()
      for (const key of path.split('.')) val = val?.[key]
      if (expected === 'notNull') return val !== null && val !== undefined
      return val === expected
    },
    { path, expected },
    { timeout },
  )
}

/** Invoke a store action by name */
export async function callStoreAction(
  page: Page,
  action: string,
  ...args: unknown[]
): Promise<unknown> {
  return page.evaluate(
    ({ action, args }) => {
      const store = (window as any).__store
      if (!store) throw new Error('Store not exposed')
      const state = store.getState()
      const fn = state[action]
      if (typeof fn !== 'function') throw new Error(`Store action "${action}" not found`)
      return fn(...args)
    },
    { action, args },
  )
}
