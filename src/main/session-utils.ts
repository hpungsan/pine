import { join, resolve } from 'path'
import { homedir } from 'os'
import { UUID_RE } from '../shared/constants'

/**
 * Resolve and validate a per-project state file path.
 * Throws if `id` is not a valid UUID or escapes `projectsDir`.
 */
export function safeProjectPath(projectsDir: string, id: string): string {
  if (!UUID_RE.test(id)) throw new Error('Invalid project id')
  const file = resolve(projectsDir, `${id}.json`)
  if (!file.startsWith(projectsDir + '/')) throw new Error('Invalid project id')
  return file
}

/**
 * Encode a project path the same way Claude Code does:
 * `/Users/foo/my-project` → `-Users-foo-my-project`
 */
export function encodeProjectPath(projectPath: string): string {
  return '-' + projectPath.split('/').filter(Boolean).join('-')
}

/** Absolute path to the Claude Code session directory for a project. */
export function claudeSessionDir(projectPath: string): string {
  return join(homedir(), '.claude', 'projects', encodeProjectPath(projectPath))
}

/** Absolute path to a specific Claude Code session JSONL file. */
export function claudeSessionFile(projectPath: string, sessionId: string): string {
  return join(claudeSessionDir(projectPath), `${sessionId}.jsonl`)
}

/**
 * Extract plain text from a Claude message `content` field.
 * Content can be a string, an array of content blocks, or something else.
 *
 * When `textOnly` is true, only blocks with `type === 'text'` are included
 * (filters out tool_use, tool_result, etc.). When false, all blocks' `.text`
 * fields are concatenated.
 */
export function extractMessageText(content: unknown, opts?: { textOnly?: boolean }): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  if (opts?.textOnly) {
    return content
      .filter((b: { type?: string }) => b.type === 'text')
      .map((b: { text?: string }) => b.text ?? '')
      .join('')
  }
  return content.map((b: { text?: string }) => b.text ?? '').join('')
}

/** Collapse all whitespace runs to a single space and trim. */
export function normalizeWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

/**
 * Parse a JSONL chunk and return the first user message's text (max 80 chars).
 * Returns null if no user message is found.
 */
export function extractFirstUserMessage(chunk: string): string | null {
  for (const line of chunk.split('\n')) {
    if (!line.trim()) continue
    try {
      const obj = JSON.parse(line)
      if (obj.type === 'user' && obj.message?.content) {
        const text = extractMessageText(obj.message.content)
        const normalized = normalizeWhitespace(text)
        return normalized ? normalized.slice(0, 80) : null
      }
    } catch { /* skip malformed lines */ }
  }
  return null
}

/**
 * Parse a JSONL chunk and return user/assistant message pairs for preview.
 * - Skips turns that are entirely tool_result blocks
 * - Extracts only text-type content blocks
 * - Truncates each message to 200 chars
 * - Returns at most 50 messages
 */
export function extractPreviewMessages(chunk: string): Array<{ role: 'user' | 'assistant'; text: string }> {
  const messages: Array<{ role: 'user' | 'assistant'; text: string }> = []
  for (const line of chunk.split('\n')) {
    if (!line.trim()) continue
    try {
      const obj = JSON.parse(line)
      if (obj.type === 'user' && obj.message?.content) {
        if (
          Array.isArray(obj.message.content) &&
          obj.message.content.every((b: { type?: string }) => b.type === 'tool_result')
        ) continue
        const text = extractMessageText(obj.message.content, { textOnly: true })
        const normalized = normalizeWhitespace(text)
        if (normalized) {
          messages.push({ role: 'user', text: normalized.slice(0, 200) })
        }
      } else if (obj.type === 'assistant' && obj.message?.content) {
        const text = extractMessageText(obj.message.content, { textOnly: true })
        const normalized = normalizeWhitespace(text)
        if (normalized) {
          messages.push({ role: 'assistant', text: normalized.slice(0, 200) })
        }
      }
    } catch { /* skip malformed lines */ }
  }
  return messages.slice(0, 50)
}
