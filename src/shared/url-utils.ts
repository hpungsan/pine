/**
 * Extract repository name from a git URL.
 * Handles HTTPS, SSH (git@host:user/repo), and SSH with port (ssh://git@host:2222/user/repo).
 * Returns null for empty/whitespace input or if no name can be derived.
 */
export function repoNameFromUrl(url: string): string | null {
  const trimmed = url.trim()
  if (!trimmed) return null

  // Strip trailing slashes and .git suffix
  let cleaned = trimmed.replace(/\/+$/, '').replace(/\.git$/, '')

  // SSH shorthand: git@host:user/repo
  const sshMatch = cleaned.match(/^git@[^:]+:(.+)$/)
  if (sshMatch) cleaned = sshMatch[1]

  // Take last path segment
  const lastSegment = cleaned.split('/').pop()?.trim()
  return lastSegment || null
}

/**
 * Basic format check for git clone URLs.
 * Requires a recognised protocol AND a path component after the host.
 * Rejects bare protocols (https://) and host-only URLs (https://github.com).
 */
export function looksLikeGitUrl(url: string): boolean {
  const trimmed = url.trim()
  // HTTPS / HTTP: host + at least one path segment
  if (/^https?:\/\/[^/]+\/\S+/.test(trimmed)) return true
  // SSH shorthand: git@host:path (path must be non-empty)
  if (/^git@[^:]+:\S+/.test(trimmed)) return true
  // SSH protocol: ssh://host/path
  if (/^ssh:\/\/[^/]+\/\S+/.test(trimmed)) return true
  return false
}
