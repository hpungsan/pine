import { describe, test, expect } from 'bun:test'
import { join } from 'path'
import { homedir } from 'os'
import {
  safeProjectPath,
  encodeProjectPath,
  claudeSessionDir,
  claudeSessionFile,
  extractMessageText,
  normalizeWhitespace,
  extractFirstUserMessage,
  extractPreviewMessages,
} from '../session-utils'

// ── safeProjectPath ──

describe('safeProjectPath', () => {
  const base = '/tmp/pine-test/projects'

  test('returns resolved path for valid UUID', () => {
    const id = '550e8400-e29b-41d4-a716-446655440000'
    expect(safeProjectPath(base, id)).toBe(`${base}/${id}.json`)
  })

  test('throws on non-UUID string', () => {
    expect(() => safeProjectPath(base, 'not-a-uuid')).toThrow('Invalid project id')
  })

  test('throws on empty string', () => {
    expect(() => safeProjectPath(base, '')).toThrow('Invalid project id')
  })

  test('throws on path traversal attempt', () => {
    expect(() => safeProjectPath(base, '../../../etc/passwd')).toThrow('Invalid project id')
  })

  test('throws on UUID with trailing path component', () => {
    // The UUID regex itself rejects this, but verify the full chain
    expect(() => safeProjectPath(base, '550e8400-e29b-41d4-a716-446655440000/../x')).toThrow('Invalid project id')
  })
})

// ── encodeProjectPath ──

describe('encodeProjectPath', () => {
  test('encodes absolute path', () => {
    expect(encodeProjectPath('/Users/foo/my-project')).toBe('-Users-foo-my-project')
  })

  test('encodes root path', () => {
    expect(encodeProjectPath('/')).toBe('-')
  })

  test('handles trailing slash', () => {
    expect(encodeProjectPath('/Users/foo/')).toBe('-Users-foo')
  })

  test('handles path with multiple consecutive slashes', () => {
    expect(encodeProjectPath('/Users//foo')).toBe('-Users-foo')
  })
})

// ── claudeSessionDir ──

describe('claudeSessionDir', () => {
  test('returns correct directory path', () => {
    const dir = claudeSessionDir('/Users/foo/project')
    expect(dir).toBe(join(homedir(), '.claude', 'projects', '-Users-foo-project'))
  })
})

// ── claudeSessionFile ──

describe('claudeSessionFile', () => {
  test('returns correct file path', () => {
    const file = claudeSessionFile('/Users/foo/project', 'abc-123')
    expect(file).toBe(join(homedir(), '.claude', 'projects', '-Users-foo-project', 'abc-123.jsonl'))
  })
})

// ── extractMessageText ──

describe('extractMessageText', () => {
  test('returns string content as-is', () => {
    expect(extractMessageText('hello world')).toBe('hello world')
  })

  test('returns empty string for non-string non-array', () => {
    expect(extractMessageText(42)).toBe('')
    expect(extractMessageText(null)).toBe('')
    expect(extractMessageText(undefined)).toBe('')
    expect(extractMessageText({})).toBe('')
  })

  test('concatenates text from all blocks (default)', () => {
    const content = [
      { type: 'text', text: 'hello ' },
      { type: 'tool_use', text: 'tool stuff' },
      { type: 'text', text: 'world' },
    ]
    expect(extractMessageText(content)).toBe('hello tool stuffworld')
  })

  test('filters to text-only blocks when textOnly=true', () => {
    const content = [
      { type: 'text', text: 'hello ' },
      { type: 'tool_use', text: 'tool stuff' },
      { type: 'text', text: 'world' },
    ]
    expect(extractMessageText(content, { textOnly: true })).toBe('hello world')
  })

  test('handles blocks without text field', () => {
    const content = [{ type: 'text' }, { type: 'text', text: 'ok' }]
    expect(extractMessageText(content)).toBe('ok')
  })

  test('returns empty string for empty array', () => {
    expect(extractMessageText([])).toBe('')
  })
})

// ── normalizeWhitespace ──

describe('normalizeWhitespace', () => {
  test('collapses multiple spaces', () => {
    expect(normalizeWhitespace('hello   world')).toBe('hello world')
  })

  test('trims leading and trailing whitespace', () => {
    expect(normalizeWhitespace('  hello  ')).toBe('hello')
  })

  test('collapses newlines and tabs', () => {
    expect(normalizeWhitespace('hello\n\t\nworld')).toBe('hello world')
  })

  test('returns empty string for whitespace-only input', () => {
    expect(normalizeWhitespace('   \n\t  ')).toBe('')
  })

  test('returns empty string for empty input', () => {
    expect(normalizeWhitespace('')).toBe('')
  })
})

// ── extractFirstUserMessage ──

describe('extractFirstUserMessage', () => {
  function jsonl(...objs: unknown[]): string {
    return objs.map((o) => JSON.stringify(o)).join('\n')
  }

  test('extracts first user message with string content', () => {
    const chunk = jsonl(
      { type: 'user', message: { content: 'Fix the bug in login' } },
      { type: 'assistant', message: { content: 'Sure, let me look.' } },
    )
    expect(extractFirstUserMessage(chunk)).toBe('Fix the bug in login')
  })

  test('extracts text from array content blocks', () => {
    const chunk = jsonl({
      type: 'user',
      message: { content: [{ type: 'text', text: 'hello ' }, { type: 'text', text: 'world' }] },
    })
    expect(extractFirstUserMessage(chunk)).toBe('hello world')
  })

  test('truncates to 80 chars', () => {
    const long = 'a'.repeat(100)
    const chunk = jsonl({ type: 'user', message: { content: long } })
    expect(extractFirstUserMessage(chunk)!.length).toBe(80)
  })

  test('normalizes whitespace before truncating', () => {
    const chunk = jsonl({ type: 'user', message: { content: '  hello\n\n  world  ' } })
    expect(extractFirstUserMessage(chunk)).toBe('hello world')
  })

  test('returns null when no user message found', () => {
    const chunk = jsonl({ type: 'assistant', message: { content: 'hi' } })
    expect(extractFirstUserMessage(chunk)).toBeNull()
  })

  test('returns null for empty chunk', () => {
    expect(extractFirstUserMessage('')).toBeNull()
  })

  test('returns null when content normalizes to empty', () => {
    const chunk = jsonl({ type: 'user', message: { content: '   ' } })
    expect(extractFirstUserMessage(chunk)).toBeNull()
  })

  test('skips malformed JSON lines', () => {
    const chunk = 'not valid json\n' + JSON.stringify({ type: 'user', message: { content: 'works' } })
    expect(extractFirstUserMessage(chunk)).toBe('works')
  })

  test('skips blank lines', () => {
    const chunk = '\n\n' + JSON.stringify({ type: 'user', message: { content: 'ok' } }) + '\n\n'
    expect(extractFirstUserMessage(chunk)).toBe('ok')
  })
})

// ── extractPreviewMessages ──

describe('extractPreviewMessages', () => {
  function jsonl(...objs: unknown[]): string {
    return objs.map((o) => JSON.stringify(o)).join('\n')
  }

  test('extracts user and assistant messages', () => {
    const chunk = jsonl(
      { type: 'user', message: { content: 'Fix the bug' } },
      { type: 'assistant', message: { content: 'On it.' } },
    )
    const msgs = extractPreviewMessages(chunk)
    expect(msgs).toEqual([
      { role: 'user', text: 'Fix the bug' },
      { role: 'assistant', text: 'On it.' },
    ])
  })

  test('skips tool_result-only user turns', () => {
    const chunk = jsonl(
      { type: 'user', message: { content: [{ type: 'tool_result', text: 'result' }] } },
      { type: 'user', message: { content: 'Real message' } },
    )
    const msgs = extractPreviewMessages(chunk)
    expect(msgs).toEqual([{ role: 'user', text: 'Real message' }])
  })

  test('filters to text-type blocks only', () => {
    const chunk = jsonl({
      type: 'assistant',
      message: { content: [{ type: 'text', text: 'visible' }, { type: 'tool_use', text: 'hidden' }] },
    })
    const msgs = extractPreviewMessages(chunk)
    expect(msgs).toEqual([{ role: 'assistant', text: 'visible' }])
  })

  test('truncates messages to 200 chars', () => {
    const long = 'a'.repeat(300)
    const chunk = jsonl({ type: 'user', message: { content: long } })
    const msgs = extractPreviewMessages(chunk)
    expect(msgs[0].text.length).toBe(200)
  })

  test('caps at 50 messages', () => {
    const lines = Array.from({ length: 60 }, (_, i) => ({
      type: i % 2 === 0 ? 'user' : 'assistant',
      message: { content: `Message ${i}` },
    }))
    const chunk = jsonl(...lines)
    const msgs = extractPreviewMessages(chunk)
    expect(msgs.length).toBe(50)
  })

  test('skips messages that normalize to empty', () => {
    const chunk = jsonl(
      { type: 'user', message: { content: '   ' } },
      { type: 'assistant', message: { content: 'real' } },
    )
    const msgs = extractPreviewMessages(chunk)
    expect(msgs).toEqual([{ role: 'assistant', text: 'real' }])
  })

  test('returns empty array for empty chunk', () => {
    expect(extractPreviewMessages('')).toEqual([])
  })

  test('skips malformed JSON lines', () => {
    const chunk = 'bad json\n' + JSON.stringify({ type: 'user', message: { content: 'ok' } })
    const msgs = extractPreviewMessages(chunk)
    expect(msgs).toEqual([{ role: 'user', text: 'ok' }])
  })

  test('normalizes whitespace in messages', () => {
    const chunk = jsonl({ type: 'user', message: { content: '  hello\n\n  world  ' } })
    const msgs = extractPreviewMessages(chunk)
    expect(msgs).toEqual([{ role: 'user', text: 'hello world' }])
  })
})
