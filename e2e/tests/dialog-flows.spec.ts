import { test, expect } from '@playwright/test'
import { launchPine, type PineApp } from '../helpers/app'
import { getStoreState, waitForStore } from '../helpers/store'
import { createTempGitRepo, type TempGitRepo } from '../helpers/git-repo'
import { sel } from '../helpers/selectors'

test.describe.configure({ mode: 'serial' })

let app: PineApp
let gitRepo: TempGitRepo

test.beforeAll(async () => {
  gitRepo = await createTempGitRepo()
  // Create an extra branch so the existing-branch dropdown has something to show
  await gitRepo.git('branch', 'feature-one')
  app = await launchPine()
  await app.page.evaluate(
    (path) => (window as any).__store.getState().openProject(path),
    gitRepo.path,
  )
  await waitForStore(app.page, 'activeProjectId', 'notNull')
})

test.afterAll(async () => {
  await app?.cleanup()
  await gitRepo?.cleanup()
})

test('NewAgentDialog: open → fill name → create via DOM', async () => {
  // Click "+ New agent" button on the default workspace
  await app.page.click(sel.newAgentBtn)

  // Dialog should appear
  const dialog = app.page.locator(sel.newAgentDialog)
  await expect(dialog).toBeVisible({ timeout: 3_000 })

  // Name input should have default value
  const nameInput = app.page.locator(sel.agentNameInput)
  await expect(nameInput).toBeVisible()

  // Clear and type a custom name
  await nameInput.fill('DOM Test Agent')

  // Create button should be enabled
  const createBtn = app.page.locator(sel.agentCreateBtn)
  await expect(createBtn).toBeEnabled()

  // Click Create
  await createBtn.click()

  // Dialog should close
  await expect(dialog).not.toBeVisible()

  // Agent should appear in the sidebar
  const agentItems = app.page.locator(sel.agentItem)
  await expect(agentItems).toHaveCount(1, { timeout: 5_000 })
  await expect(agentItems.first()).toContainText('DOM Test Agent')
})

test('NewWorkspaceDialog: worktree with existing branch via DOM', async () => {
  // Click "+ New workspace" button
  await app.page.click(sel.newWorkspaceBtn)

  // Dialog should appear
  const dialog = app.page.locator(sel.newWorkspaceDialog)
  await expect(dialog).toBeVisible({ timeout: 3_000 })

  // Fill workspace name
  const nameInput = app.page.locator(sel.workspaceNameInput)
  await nameInput.fill('Worktree WS')

  // Switch to Worktree type
  await app.page.click(sel.workspaceTypeWorktree)

  // Switch to Existing branch mode
  await app.page.click(sel.branchModeExisting)

  // Wait for branches to load (dropdown trigger should appear)
  const trigger = app.page.locator(sel.branchDropdownTrigger)
  await expect(trigger).toBeVisible({ timeout: 5_000 })

  // Open the branch dropdown
  await trigger.click()

  // Branch items should be visible
  const branchItems = app.page.locator(sel.branchDropdownItem)
  await expect(branchItems.first()).toBeVisible({ timeout: 3_000 })

  // Should list our branches (main is excluded since it's checked out; feature-one should be there)
  const branchTexts = await branchItems.allTextContents()
  expect(branchTexts).toContain('feature-one')

  // Select feature-one
  await branchItems.filter({ hasText: 'feature-one' }).click()

  // Dropdown should close, trigger should show selected branch
  await expect(trigger).toContainText('feature-one')

  // Create button should be enabled
  const createBtn = app.page.locator(sel.workspaceCreateBtn)
  await expect(createBtn).toBeEnabled()

  // Click Create
  await createBtn.click()

  // Dialog should close
  await expect(dialog).not.toBeVisible({ timeout: 10_000 })

  // Should now have 2 workspaces
  await waitForStore(app.page, 'workspaces.length', 2)

  // Verify the new workspace is a worktree with the right branch
  const state = await getStoreState(app.page)
  const workspaces = state.workspaces as any[]
  const wtWorkspace = workspaces.find((w: any) => w.name === 'Worktree WS')
  expect(wtWorkspace).toBeTruthy()
  expect(wtWorkspace.type).toBe('worktree')
  expect(wtWorkspace.branch).toBe('feature-one')
})
