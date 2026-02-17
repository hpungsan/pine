import { describe, test, expect, beforeEach, afterEach } from 'bun:test'
import { mkdir, readFile, rm, writeFile } from 'fs/promises'
import { join } from 'path'
import { tmpdir } from 'os'
import { HooksManager } from '../hooks-manager'

let testDir: string
let manager: HooksManager

beforeEach(async () => {
  testDir = join(tmpdir(), `pine-hooks-test-${crypto.randomUUID()}`)
  await mkdir(testDir, { recursive: true })
  manager = new HooksManager()
})

afterEach(async () => {
  await rm(testDir, { recursive: true, force: true })
})

async function readConfig(projectPath: string) {
  const raw = await readFile(join(projectPath, '.claude', 'settings.local.json'), 'utf-8')
  return JSON.parse(raw)
}

describe('HooksManager.ensureHooksConfigured', () => {
  test('creates hooks config from scratch', async () => {
    await manager.ensureHooksConfigured(testDir)
    const config = await readConfig(testDir)

    expect(config.hooks.UserPromptSubmit).toHaveLength(1)
    expect(config.hooks.Stop).toHaveLength(1)
    expect(config.hooks.Notification).toHaveLength(1)
  })

  test('preserves user hooks in separate entries', async () => {
    const claudeDir = join(testDir, '.claude')
    await mkdir(claudeDir, { recursive: true })
    await writeFile(join(claudeDir, 'settings.local.json'), JSON.stringify({
      hooks: {
        UserPromptSubmit: [
          { hooks: [{ type: 'command', command: '/user/custom-hook.sh' }] },
        ],
      },
    }))

    await manager.ensureHooksConfigured(testDir)
    const config = await readConfig(testDir)

    // User hook preserved + Pine hook added
    expect(config.hooks.UserPromptSubmit).toHaveLength(2)
    const commands = config.hooks.UserPromptSubmit.flatMap(
      (e: any) => e.hooks.map((h: any) => h.command)
    )
    expect(commands).toContainEqual('/user/custom-hook.sh')
    expect(commands.some((c: string) => c.includes('.pine/hooks/activity.sh'))).toBe(true)
  })

  test('preserves user hooks combined in same entry as Pine hook', async () => {
    const claudeDir = join(testDir, '.claude')
    await mkdir(claudeDir, { recursive: true })
    // Simulate a mixed entry: user hook + Pine hook in the same entry
    await writeFile(join(claudeDir, 'settings.local.json'), JSON.stringify({
      hooks: {
        UserPromptSubmit: [
          {
            hooks: [
              { type: 'command', command: '/user/custom-hook.sh' },
              { type: 'command', command: '/Users/me/.pine/hooks/activity.sh' },
            ],
          },
        ],
      },
    }))

    await manager.ensureHooksConfigured(testDir)
    const config = await readConfig(testDir)

    // User hook preserved in its (now stripped) entry, Pine hook re-added as new entry
    expect(config.hooks.UserPromptSubmit).toHaveLength(2)
    const allCommands = config.hooks.UserPromptSubmit.flatMap(
      (e: any) => e.hooks.map((h: any) => h.command)
    )
    expect(allCommands).toContainEqual('/user/custom-hook.sh')
    // Only one Pine hook (the fresh one), not the old one
    const pineCommands = allCommands.filter((c: string) => c.includes('.pine/hooks/'))
    expect(pineCommands).toHaveLength(1)
  })

  test('deduplicates Pine hooks on repeated calls', async () => {
    await manager.ensureHooksConfigured(testDir)
    await manager.ensureHooksConfigured(testDir)
    await manager.ensureHooksConfigured(testDir)

    const config = await readConfig(testDir)
    expect(config.hooks.UserPromptSubmit).toHaveLength(1)
    expect(config.hooks.Stop).toHaveLength(1)
    expect(config.hooks.Notification).toHaveLength(1)
  })

  test('deduplicates Pine hooks when PINE_STATE_DIR is set', async () => {
    const customStateDir = join(tmpdir(), `pine-custom-state-${crypto.randomUUID()}`)
    const origEnv = process.env.PINE_STATE_DIR
    process.env.PINE_STATE_DIR = customStateDir
    try {
      const customManager = new HooksManager()
      await customManager.ensureHooksConfigured(testDir)
      await customManager.ensureHooksConfigured(testDir)
      await customManager.ensureHooksConfigured(testDir)

      const config = await readConfig(testDir)
      expect(config.hooks.UserPromptSubmit).toHaveLength(1)
      expect(config.hooks.Stop).toHaveLength(1)
      expect(config.hooks.Notification).toHaveLength(1)

      // Verify the commands use the custom state dir, not ~/.pine
      const cmd = config.hooks.UserPromptSubmit[0].hooks[0].command
      expect(cmd).toContain(customStateDir)
      expect(cmd).not.toContain('.pine/hooks/')
    } finally {
      if (origEnv === undefined) delete process.env.PINE_STATE_DIR
      else process.env.PINE_STATE_DIR = origEnv
      await rm(customStateDir, { recursive: true, force: true }).catch(() => {})
    }
  })

  test('does not clobber corrupt JSON', async () => {
    const claudeDir = join(testDir, '.claude')
    await mkdir(claudeDir, { recursive: true })
    const settingsPath = join(claudeDir, 'settings.local.json')
    const corrupt = '{broken json!!'
    await writeFile(settingsPath, corrupt)

    await manager.ensureHooksConfigured(testDir)

    const after = await readFile(settingsPath, 'utf-8')
    expect(after).toBe(corrupt)
  })

  test('does not clobber top-level JSON array', async () => {
    const claudeDir = join(testDir, '.claude')
    await mkdir(claudeDir, { recursive: true })
    const settingsPath = join(claudeDir, 'settings.local.json')
    const arrayContent = '[]'
    await writeFile(settingsPath, arrayContent)

    await manager.ensureHooksConfigured(testDir)

    const after = await readFile(settingsPath, 'utf-8')
    expect(after).toBe(arrayContent)
  })

  test('does not clobber empty file', async () => {
    const claudeDir = join(testDir, '.claude')
    await mkdir(claudeDir, { recursive: true })
    const settingsPath = join(claudeDir, 'settings.local.json')
    await writeFile(settingsPath, '')

    await manager.ensureHooksConfigured(testDir)

    const after = await readFile(settingsPath, 'utf-8')
    expect(after).toBe('')
  })

  test('initializes hooks when hooks key is not an object', async () => {
    const claudeDir = join(testDir, '.claude')
    await mkdir(claudeDir, { recursive: true })
    await writeFile(join(claudeDir, 'settings.local.json'), JSON.stringify({
      hooks: 'not-an-object',
    }))

    await manager.ensureHooksConfigured(testDir)
    const config = await readConfig(testDir)

    expect(config.hooks.UserPromptSubmit).toHaveLength(1)
    expect(config.hooks.Stop).toHaveLength(1)
    expect(config.hooks.Notification).toHaveLength(1)
  })

  test('preserves non-hooks config keys', async () => {
    const claudeDir = join(testDir, '.claude')
    await mkdir(claudeDir, { recursive: true })
    await writeFile(join(claudeDir, 'settings.local.json'), JSON.stringify({
      model: 'opus',
      permissions: { allow: ['Read'] },
    }))

    await manager.ensureHooksConfigured(testDir)
    const config = await readConfig(testDir)

    expect(config.model).toBe('opus')
    expect(config.permissions).toEqual({ allow: ['Read'] })
    expect(config.hooks.UserPromptSubmit).toHaveLength(1)
  })
})
