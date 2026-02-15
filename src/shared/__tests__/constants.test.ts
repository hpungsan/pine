import { describe, test, expect } from 'bun:test'
import { UUID_RE } from '../constants'

describe('UUID_RE', () => {
  test('matches a valid lowercase UUID', () => {
    expect(UUID_RE.test('550e8400-e29b-41d4-a716-446655440000')).toBe(true)
  })

  test('matches a valid uppercase UUID', () => {
    expect(UUID_RE.test('550E8400-E29B-41D4-A716-446655440000')).toBe(true)
  })

  test('matches mixed-case UUID', () => {
    expect(UUID_RE.test('550e8400-E29B-41d4-A716-446655440000')).toBe(true)
  })

  test('rejects empty string', () => {
    expect(UUID_RE.test('')).toBe(false)
  })

  test('rejects UUID without dashes', () => {
    expect(UUID_RE.test('550e8400e29b41d4a716446655440000')).toBe(false)
  })

  test('rejects UUID with extra characters', () => {
    expect(UUID_RE.test('550e8400-e29b-41d4-a716-446655440000x')).toBe(false)
    expect(UUID_RE.test('x550e8400-e29b-41d4-a716-446655440000')).toBe(false)
  })

  test('rejects UUID with wrong segment lengths', () => {
    expect(UUID_RE.test('550e840-e29b-41d4-a716-446655440000')).toBe(false)
    expect(UUID_RE.test('550e8400-e29-41d4-a716-446655440000')).toBe(false)
  })

  test('rejects non-hex characters', () => {
    expect(UUID_RE.test('550g8400-e29b-41d4-a716-446655440000')).toBe(false)
  })

  test('rejects path traversal attempts', () => {
    expect(UUID_RE.test('../../../etc/passwd')).toBe(false)
    expect(UUID_RE.test('550e8400-e29b-41d4-a716-44665544000/')).toBe(false)
  })

  test('is not sticky across calls (no global flag)', () => {
    const uuid = '550e8400-e29b-41d4-a716-446655440000'
    expect(UUID_RE.test(uuid)).toBe(true)
    expect(UUID_RE.test(uuid)).toBe(true)
  })
})
