import { useState, useEffect, useMemo, useRef } from 'react'
import { userFacingError } from '../../../shared/error-messages'
import type { GhRepo } from '../../../shared/gh-types'
import styles from './GhCloneDialog.module.css'

interface Props {
  onClone: (url: string, parentDir: string) => Promise<void>
  onCancel: () => void
}

export function GhCloneDialog({ onClone, onCancel }: Props) {
  const [repos, setRepos] = useState<GhRepo[]>([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState('')
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [cloning, setCloning] = useState(false)

  const [error, setError] = useState<string | null>(null)
  const [loadError, setLoadError] = useState(false)

  useEffect(() => {
    let cancelled = false
    window.api.gh.listRepos()
      .then((result) => {
        if (cancelled) return
        setRepos(result)
      })
      .catch(() => { if (!cancelled) setLoadError(true) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [])

  const filtered = useMemo(() => {
    if (!filter.trim()) return repos
    const q = filter.toLowerCase()
    return repos.filter(
      (r) => r.nameWithOwner.toLowerCase().includes(q) || (r.description ?? '').toLowerCase().includes(q),
    )
  }, [repos, filter])

  const username = repos.length > 0 ? repos[0].nameWithOwner.split('/')[0] : null

  const selectedRepo = selectedKey !== null ? filtered.find((r) => r.nameWithOwner === selectedKey) ?? null : null

  const handleClone = async () => {
    if (!selectedRepo || cloning) return
    setError(null)
    const parentDir = await window.api.app.selectDirectory()
    if (!parentDir) return
    setCloning(true)
    try {
      await onClone(selectedRepo.sshUrl, parentDir)
      onCancel()
    } catch (err) {
      setError(userFacingError(err instanceof Error ? err.message : String(err)))
    } finally {
      setCloning(false)
    }
  }

  const handleCloneRef = useRef(handleClone)
  handleCloneRef.current = handleClone

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (cloning) return
      if (e.key === 'Escape') onCancel()
      if (e.key === 'Enter' && selectedRepo) { e.preventDefault(); handleCloneRef.current() }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onCancel, cloning, selectedRepo])

  return (
    <div className={styles.overlay} onClick={cloning ? undefined : onCancel}>
      <div className={styles.dialog} onClick={(e) => e.stopPropagation()}>
        <div className={styles.title}>
          Clone from GitHub{username ? ` — @${username}` : ''}
        </div>

        <input
          className={styles.filterInput}
          value={filter}
          onChange={(e) => { setFilter(e.target.value); setSelectedKey(null); setError(null) }}
          placeholder="Filter repos..."
          autoFocus
          disabled={cloning}
          data-testid="gh-filter-input"
        />

        {loading ? (
          <div className={styles.loading}>Loading repos...</div>
        ) : loadError ? (
          <div className={styles.loading}>Failed to load repos</div>
        ) : (
          <div className={styles.repoList}>
            {filtered.length === 0 && (
              <div className={styles.loading}>No repos found</div>
            )}
            {filtered.map((repo, i) => (
              <div
                key={repo.nameWithOwner}
                className={`${styles.repoItem} ${selectedKey === repo.nameWithOwner ? styles.repoItemSelected : ''}`}
                onClick={() => { setSelectedKey(repo.nameWithOwner); setError(null) }}
                data-testid="gh-repo-item"
              >
                <div className={styles.repoNameRow}>
                  <span className={styles.repoName}>{repo.nameWithOwner}</span>
                  {repo.isPrivate && <span className={styles.privateBadge}>P</span>}
                </div>
                {repo.description && (
                  <span className={styles.repoDesc}>{repo.description}</span>
                )}
              </div>
            ))}
          </div>
        )}

        {error && <div className={styles.error}>{error}</div>}

        <div className={styles.actions}>
          <button className={styles.cancelBtn} onClick={onCancel} disabled={cloning}>
            Cancel
          </button>
          <button
            className={styles.confirmBtn}
            onClick={handleClone}
            disabled={!selectedRepo || cloning}
            data-testid="gh-clone-confirm-btn"
          >
            {cloning ? 'Cloning...' : 'Clone'}
          </button>
        </div>
      </div>
    </div>
  )
}
