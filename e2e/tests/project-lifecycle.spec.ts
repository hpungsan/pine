import { test, expect } from '@playwright/test'
import { readFile } from 'fs/promises'
import { join } from 'path'
import { launchPine, type PineApp } from '../helpers/app'
import { getStoreState, callStoreAction, waitForStore } from '../helpers/store'
import { createTempGitRepo, createTempDir, type TempGitRepo, type TempDir } from '../helpers/git-repo'
import { sel } from '../helpers/selectors'

const fakeUUID = '00000000-0000-0000-0000-000000000001'

let gitRepo: TempGitRepo
let plainDir: TempDir

test.beforeAll(async () => {
  gitRepo = await createTempGitRepo()
  plainDir = await createTempDir()
})

test.afterAll(async () => {
  await gitRepo?.cleanup()
  await plainDir?.cleanup()
})

test('project lifecycle + persistence + hydration', async () => {
  // --- Launch 1: set up state ---
  const app1 = await launchPine()
  const { stateDir, tmpDir } = app1

  // Open git repo
  await callStoreAction(app1.page, 'openProject', gitRepo.path)
  await waitForStore(app1.page, 'activeProjectId', 'notNull')

  let state = await getStoreState(app1.page)
  expect(state.projectIsGit).toBe(true)
  const workspaces = state.workspaces as any[]
  expect(workspaces[0].branch).toBe('main')
  expect(workspaces[0].type).toBe('base')

  // Open non-git directory
  await callStoreAction(app1.page, 'openProject', plainDir.path)
  await waitForStore(app1.page, 'projectIsGit', false)

  state = await getStoreState(app1.page)
  expect(state.projects).toHaveLength(2)

  // Switch back to git project via dropdown UI
  await app1.page.click(sel.projectDropdown)
  await app1.page.locator(sel.projectDropdownItem).first().click()
  await waitForStore(app1.page, 'projectIsGit', true)

  // Set theme and font
  await callStoreAction(app1.page, 'setTheme', 'light')
  await callStoreAction(app1.page, 'setFontSize', 16)

  // Add workspace + agent
  await callStoreAction(app1.page, 'addWorkspace', 'Second WS')
  await waitForStore(app1.page, 'workspaces.length', 2)

  state = await getStoreState(app1.page)
  const wsId = (state.workspaces as any[])[1].id
  await callStoreAction(app1.page, 'importAgent', wsId, 'Test Agent', fakeUUID)

  // Wait for persistence to disk
  const stateFile = join(stateDir, 'state.json')
  await expect(async () => {
    const raw = await readFile(stateFile, 'utf-8')
    const persisted = JSON.parse(raw)
    expect(persisted.projects).toHaveLength(2)
  }).toPass({ timeout: 5_000 })

  state = await getStoreState(app1.page)
  const projectId = state.activeProjectId as string
  const projectFile = join(stateDir, 'projects', `${projectId}.json`)
  await expect(async () => {
    const raw = await readFile(projectFile, 'utf-8')
    const persisted = JSON.parse(raw)
    expect(persisted.workspaces).toHaveLength(2)
  }).toPass({ timeout: 5_000 })

  // Close app (keep dirs)
  await app1.electronApp.close().catch(() => {})

  // --- Launch 2: verify hydration ---
  const app2 = await launchPine({ stateDir, tmpDir })

  state = await getStoreState(app2.page)
  expect(state.theme).toBe('light')
  expect(state.fontSize).toBe(16)
  expect(state.projects).toHaveLength(2)
  expect(state.activeProjectId).toBeTruthy()

  // Wait for project data to load
  await waitForStore(app2.page, 'workspaces.length', 2)

  state = await getStoreState(app2.page)
  expect(state.workspaces).toHaveLength(2)

  // Agent hydrated as dead
  const agents = (state.workspaces as any[])[1].agents
  expect(agents).toHaveLength(1)
  expect(agents[0].status).toBe('dead')
  expect(agents[0].ptyId).toBeNull()

  await app2.cleanup()
  // app1 owns the temp root dir; remove it last (after app2 closes).
  await app1.cleanup()
})
