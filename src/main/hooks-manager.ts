import { mkdir, writeFile, readFile, chmod } from 'fs/promises'
import { join } from 'path'
import { homedir } from 'os'

const ACTIVITY_SCRIPT = `#!/bin/bash
[ -z "$PINE_AGENT_ID" ] && exit 0
DIR="\${PINE_TMP_DIR:-/tmp}/pine-activity"
mkdir -p "$DIR"
touch "$DIR/$PINE_AGENT_ID"
exit 0
`

const NOTIFY_SCRIPT = `#!/bin/bash
[ -z "$PINE_AGENT_ID" ] && exit 0
ACTIVITY_DIR="\${PINE_TMP_DIR:-/tmp}/pine-activity"
NOTIFY_DIR="\${PINE_TMP_DIR:-/tmp}/pine-notify"
mkdir -p "$NOTIFY_DIR"
# Atomic write: tmp + mv
TMPFILE="$NOTIFY_DIR/.$PINE_AGENT_ID.tmp"
echo "$PINE_AGENT_ID" > "$TMPFILE"
mv "$TMPFILE" "$NOTIFY_DIR/$PINE_AGENT_ID"
# Remove activity marker
rm -f "$ACTIVITY_DIR/$PINE_AGENT_ID"
exit 0
`

export class HooksManager {
  async ensureScripts(): Promise<void> {
    const stateBase = process.env.PINE_STATE_DIR || join(homedir(), '.pine')
    const hooksDir = join(stateBase, 'hooks')
    await mkdir(hooksDir, { recursive: true })
    const activityPath = join(hooksDir, 'activity.sh')
    const notifyPath = join(hooksDir, 'notify.sh')
    await writeFile(activityPath, ACTIVITY_SCRIPT, 'utf-8')
    await writeFile(notifyPath, NOTIFY_SCRIPT, 'utf-8')
    await chmod(activityPath, 0o755)
    await chmod(notifyPath, 0o755)
  }

  async ensureHooksConfigured(projectPath: string): Promise<void> {
    const claudeDir = join(projectPath, '.claude')
    const settingsPath = join(claudeDir, 'settings.local.json')

    await mkdir(claudeDir, { recursive: true })

    let config: Record<string, unknown> = {}
    try {
      const raw = await readFile(settingsPath, 'utf-8')
      const parsed = JSON.parse(raw)
      // Guard: only use parsed value if it's a plain object
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        config = parsed
      } else {
        return // valid JSON but not an object — don't clobber
      }
    } catch (err: unknown) {
      const code = (err as NodeJS.ErrnoException).code
      if (code !== 'ENOENT') return // file exists but is corrupt — don't clobber
    }

    const rawHooks = config.hooks
    const hooks: Record<string, unknown[]> =
      typeof rawHooks === 'object' && rawHooks !== null && !Array.isArray(rawHooks)
        ? (rawHooks as Record<string, unknown[]>)
        : {}
    config.hooks = hooks

    const stateBase = process.env.PINE_STATE_DIR || join(homedir(), '.pine')
    const activityCmd = join(stateBase, 'hooks', 'activity.sh')
    const notifyCmd = join(stateBase, 'hooks', 'notify.sh')

    const pineActivity = {
      hooks: [{ type: 'command', command: activityCmd }],
    }
    const pineNotify = {
      hooks: [{ type: 'command', command: notifyCmd }],
    }

    const pineCommands = new Set([activityCmd, notifyCmd])
    const isPineHook = (hook: unknown): boolean => {
      if (typeof hook !== 'object' || hook === null) return false
      const cmd = (hook as Record<string, unknown>).command
      if (typeof cmd !== 'string') return false
      // Match exact current commands, or legacy ~/.pine/hooks/ paths from older installs
      return pineCommands.has(cmd) || /[/\\]\.pine[/\\]hooks[/\\](activity|notify)\.sh$/.test(cmd)
    }

    const mergeEvent = (event: string, entry: typeof pineActivity) => {
      const existing = Array.isArray(hooks[event]) ? hooks[event] : []
      // Strip Pine hooks from within entries, preserving any user hooks in the same entry
      const filtered = existing.map((e: unknown) => {
        if (typeof e !== 'object' || e === null) return e
        const rec = e as Record<string, unknown>
        const h = Array.isArray(rec.hooks) ? rec.hooks : []
        const kept = h.filter((hook) => !isPineHook(hook))
        if (kept.length === h.length) return e  // no Pine hooks, keep as-is
        if (kept.length === 0) return null       // entry was all Pine hooks, drop it
        return { ...rec, hooks: kept }
      }).filter((e) => e !== null)
      hooks[event] = [...filtered, entry]
    }

    mergeEvent('UserPromptSubmit', pineActivity)
    mergeEvent('Stop', pineNotify)
    mergeEvent('Notification', pineNotify)

    config.hooks = hooks
    await writeFile(settingsPath, JSON.stringify(config, null, 2) + '\n', 'utf-8')
  }
}
