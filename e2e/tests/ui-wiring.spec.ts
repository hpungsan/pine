import { test, expect } from '@playwright/test'
import { launchPine, type PineApp } from '../helpers/app'
import { getStoreState, callStoreAction, waitForStore } from '../helpers/store'
import { createTempGitRepo, type TempGitRepo } from '../helpers/git-repo'
import { sel } from '../helpers/selectors'

const fakeUUID = '00000000-0000-0000-0000-000000000002'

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

test('ConfirmDialog via workspace delete + keyboard', async () => {
  // Add a second workspace with an agent
  await callStoreAction(app.page, 'addWorkspace', 'Doomed WS')
  await waitForStore(app.page, 'workspaces.length', 2)

  let state = await getStoreState(app.page)
  const wsId = (state.workspaces as any[])[1].id
  await callStoreAction(app.page, 'importAgent', wsId, 'Agent', fakeUUID)

  // Verify agent exists in sidebar
  const agentItems = app.page.locator(sel.agentItem)
  await expect(agentItems).toHaveCount(1)

  // Click the second workspace's delete button → ConfirmDialog
  await app.page.locator(sel.workspaceDeleteBtn).nth(1).click()
  const confirmBtn = app.page.locator(sel.confirmBtn)
  await expect(confirmBtn).toBeVisible()

  // Dialog should mention the agent
  const dialogText = await app.page.locator(sel.confirmDialog).textContent()
  expect(dialogText).toContain('1 agent')

  // Escape dismisses
  await app.page.keyboard.press('Escape')
  await expect(confirmBtn).not.toBeVisible()

  // Workspace + agent still exist
  state = await getStoreState(app.page)
  expect(state.workspaces).toHaveLength(2)
  await expect(agentItems).toHaveCount(1)

  // Click delete again → ConfirmDialog reappears
  await app.page.locator(sel.workspaceDeleteBtn).nth(1).click()
  await expect(confirmBtn).toBeVisible()

  // Enter confirms
  await app.page.keyboard.press('Enter')
  await waitForStore(app.page, 'workspaces.length', 1)

  // Agent removed
  await expect(agentItems).toHaveCount(0)
})

test('settings toggle affects DOM', async () => {
  // Open settings
  await app.page.click(sel.settingsBtn)
  let state = await getStoreState(app.page)
  expect(state.settingsOpen).toBe(true)

  // Theme toggle visible
  const themeToggle = app.page.locator(sel.themeToggle)
  await expect(themeToggle).toBeVisible()

  // Toggle to light
  await app.page.click(sel.themeToggle)
  let theme = await app.page.evaluate(() =>
    document.documentElement.dataset.theme,
  )
  expect(theme).toBe('light')

  state = await getStoreState(app.page)
  expect(state.theme).toBe('light')

  // Toggle back to dark
  await app.page.click(sel.themeToggle)
  theme = await app.page.evaluate(() =>
    document.documentElement.dataset.theme,
  )
  expect(theme).toBe('dark')

  // Close settings
  await app.page.click(sel.settingsBtn)
  state = await getStoreState(app.page)
  expect(state.settingsOpen).toBe(false)
})

test('bottom panel shell lifecycle', async () => {
  // Toggle opens panel with first shell
  await callStoreAction(app.page, 'toggleBottomPanel')
  await waitForStore(app.page, 'bottomShells.length', 1)

  let state = await getStoreState(app.page)
  expect(state.bottomPanelOpen).toBe(true)
  expect(state.activeBottomShellId).toBeTruthy()

  // Add second shell
  await callStoreAction(app.page, 'addBottomShell')
  await waitForStore(app.page, 'bottomShells.length', 2)

  // Remove first shell — panel stays open
  state = await getStoreState(app.page)
  const firstId = (state.bottomShells as any[])[0].id
  await callStoreAction(app.page, 'removeBottomShell', firstId)
  await waitForStore(app.page, 'bottomShells.length', 1)

  state = await getStoreState(app.page)
  expect(state.bottomPanelOpen).toBe(true)

  // Remove last shell — panel closes
  const lastId = (state.bottomShells as any[])[0].id
  await callStoreAction(app.page, 'removeBottomShell', lastId)
  await waitForStore(app.page, 'bottomShells.length', 0)

  state = await getStoreState(app.page)
  expect(state.bottomPanelOpen).toBe(false)
})
