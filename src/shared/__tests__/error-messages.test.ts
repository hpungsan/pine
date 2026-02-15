import { describe, expect, test } from 'bun:test'
import { userFacingError } from '../error-messages'

describe('userFacingError', () => {
  test('maps BRANCH_CHECKED_OUT to user-friendly message', () => {
    const result = userFacingError('BRANCH_CHECKED_OUT')
    expect(result).toBe('This branch is already checked out in another worktree.')
    expect(result).not.toBe('BRANCH_CHECKED_OUT')
  })

  test('maps BRANCH_ALREADY_EXISTS to user-friendly message', () => {
    const result = userFacingError('BRANCH_ALREADY_EXISTS')
    expect(result).toContain('already exists')
    expect(result).not.toBe('BRANCH_ALREADY_EXISTS')
  })

  test('maps WORKTREE_PATH_EXISTS to user-friendly message', () => {
    const result = userFacingError('WORKTREE_PATH_EXISTS')
    expect(result).toContain('already exists')
    expect(result).not.toBe('WORKTREE_PATH_EXISTS')
  })

  test('maps WORKTREE_DIRTY to user-friendly message', () => {
    const result = userFacingError('WORKTREE_DIRTY')
    expect(result).toContain('uncommitted')
    expect(result).not.toBe('WORKTREE_DIRTY')
  })

  test('passes through unknown messages unchanged', () => {
    expect(userFacingError('Some other error')).toBe('Some other error')
  })

  test('passes through already-friendly messages unchanged', () => {
    const msg = 'Branch "foo" not found'
    expect(userFacingError(msg)).toBe(msg)
  })
})
