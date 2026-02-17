import { test, expect } from '@playwright/test'
import { access, writeFile } from 'fs/promises'
import { join } from 'path'
import { launchPine, type PineApp } from '../helpers/app'
import { getStoreState, callStoreAction, waitForStore } from '../helpers/store'
import { createTempGitRepo, type TempGitRepo } from '../helpers/git-repo'
import { sel } from '../helpers/selectors'

test.describe.configure({ mode: 'serial' })

let app: PineApp
let gitRepo: TempGitRepo

test.beforeAll(async () => {
  app = await launchPine()
  gitRepo = await createTempGitRepo()
  await callStoreAction(app.page, 'openProject', gitRepo.path)
  await waitForStore(app.page, 'activeProjectId', 'notNull')
})

test.afterAll(async () => {
  await app?.cleanup()
  await gitRepo?.cleanup()
})

test('worktree create + clean remove', async () => {
  await callStoreAction(app.page, 'addWorktree', 'wt-test', 'wt-branch', true)
  await waitForStore(app.page, 'workspaces.length', 2)

  let state = await getStoreState(app.page)
  const workspaces = state.workspaces as any[]
  expect(workspaces[1].type).toBe('worktree')
  expect(workspaces[1].branch).toBe('wt-branch')

  // Verify worktree directory exists on disk
  const wtPath = workspaces[1].path
  await expect(async () => {
    await access(wtPath)
  }).toPass({ timeout: 3_000 })

  // Remove worktree (clean, with disk deletion)
  const wtId = workspaces[1].id
  await callStoreAction(app.page, 'removeWorkspace', wtId, true)
  await waitForStore(app.page, 'workspaces.length', 1)

  // Verify directory removed
  await expect(async () => {
    try {
      await access(wtPath)
      throw new Error('still exists')
    } catch (e: any) {
      expect(e.code).toBe('ENOENT')
    }
  }).toPass({ timeout: 3_000 })
})

test('worktree dirty-delete → ConfirmDialog → force', async () => {
  await callStoreAction(app.page, 'addWorktree', 'dirty-wt', 'dirty-branch', true)
  await waitForStore(app.page, 'workspaces.length', 2)

  let state = await getStoreState(app.page)
  const workspaces = state.workspaces as any[]
  const wtPath = workspaces[1].path
  const wtId = workspaces[1].id

  // Write dirty file into worktree
  await writeFile(join(wtPath, 'dirty.txt'), 'dirty')

  // Attempt to remove — should trigger ConfirmDialog (worktree is dirty)
  await callStoreAction(app.page, 'removeWorkspace', wtId, true)

  // ConfirmDialog should appear with "Uncommitted Changes" title
  const confirmBtn = app.page.locator(sel.confirmBtn)
  await expect(confirmBtn).toBeVisible({ timeout: 5_000 })

  // Cancel — workspace should survive
  await app.page.click(sel.cancelBtn)
  await expect(confirmBtn).not.toBeVisible()

  state = await getStoreState(app.page)
  expect(state.workspaces).toHaveLength(2)

  // Try again → ConfirmDialog reappears
  await callStoreAction(app.page, 'removeWorkspace', wtId, true)
  await expect(confirmBtn).toBeVisible({ timeout: 5_000 })

  // Force delete
  await app.page.click(sel.confirmBtn)
  await waitForStore(app.page, 'workspaces.length', 1)

  // Verify directory removed from disk
  await expect(async () => {
    try {
      await access(wtPath)
      throw new Error('still exists')
    } catch (e: any) {
      expect(e.code).toBe('ENOENT')
    }
  }).toPass({ timeout: 3_000 })
})
