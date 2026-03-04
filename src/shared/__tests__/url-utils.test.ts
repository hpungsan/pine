import { describe, expect, test } from 'bun:test'
import { repoNameFromUrl, looksLikeGitUrl } from '../url-utils'

describe('repoNameFromUrl', () => {
  test('HTTPS URL', () => {
    expect(repoNameFromUrl('https://github.com/user/repo.git')).toBe('repo')
  })

  test('HTTPS URL without .git suffix', () => {
    expect(repoNameFromUrl('https://github.com/user/repo')).toBe('repo')
  })

  test('SSH URL', () => {
    expect(repoNameFromUrl('git@github.com:user/repo.git')).toBe('repo')
  })

  test('SSH URL without .git suffix', () => {
    expect(repoNameFromUrl('git@github.com:user/repo')).toBe('repo')
  })

  test('SSH with port', () => {
    expect(repoNameFromUrl('ssh://git@host:2222/user/repo.git')).toBe('repo')
  })

  test('trailing slashes stripped', () => {
    expect(repoNameFromUrl('https://github.com/user/repo/')).toBe('repo')
    expect(repoNameFromUrl('https://github.com/user/repo.git/')).toBe('repo')
  })

  test('empty string returns null', () => {
    expect(repoNameFromUrl('')).toBeNull()
  })

  test('whitespace-only returns null', () => {
    expect(repoNameFromUrl('   ')).toBeNull()
  })

  test('nested paths', () => {
    expect(repoNameFromUrl('https://gitlab.com/group/subgroup/repo.git')).toBe('repo')
  })
})

describe('looksLikeGitUrl', () => {
  test('HTTPS URL', () => {
    expect(looksLikeGitUrl('https://github.com/user/repo.git')).toBe(true)
  })

  test('HTTP URL', () => {
    expect(looksLikeGitUrl('http://github.com/user/repo.git')).toBe(true)
  })

  test('SSH shorthand', () => {
    expect(looksLikeGitUrl('git@github.com:user/repo.git')).toBe(true)
  })

  test('SSH protocol', () => {
    expect(looksLikeGitUrl('ssh://git@host:2222/user/repo.git')).toBe(true)
  })

  test('random text is not a git URL', () => {
    expect(looksLikeGitUrl('not-a-url')).toBe(false)
  })

  test('empty string', () => {
    expect(looksLikeGitUrl('')).toBe(false)
  })

  test('ftp is not a git URL', () => {
    expect(looksLikeGitUrl('ftp://host/repo')).toBe(false)
  })

  test('bare https protocol rejected', () => {
    expect(looksLikeGitUrl('https://')).toBe(false)
  })

  test('host-only HTTPS rejected', () => {
    expect(looksLikeGitUrl('https://github.com')).toBe(false)
  })

  test('host with trailing slash rejected', () => {
    expect(looksLikeGitUrl('https://github.com/')).toBe(false)
  })

  test('SSH shorthand without path rejected', () => {
    expect(looksLikeGitUrl('git@host:')).toBe(false)
  })

  test('SSH protocol without path rejected', () => {
    expect(looksLikeGitUrl('ssh://host/')).toBe(false)
  })

  test('single-segment path accepted', () => {
    expect(looksLikeGitUrl('https://myhost/repo.git')).toBe(true)
    expect(looksLikeGitUrl('git@host:repo')).toBe(true)
    expect(looksLikeGitUrl('ssh://host/repo')).toBe(true)
  })
})
