import { useState, useEffect, useRef } from 'react'
import { looksLikeGitUrl } from '../../../shared/url-utils'
import { userFacingError } from '../../../shared/error-messages'
import styles from './CloneDialog.module.css'

interface Props {
  onClone: (url: string, parentDir: string) => Promise<void>
  onCancel: () => void
}

export function CloneDialog({ onClone, onCancel }: Props) {
  const [url, setUrl] = useState('')
  const [cloning, setCloning] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const valid = looksLikeGitUrl(url)

  const handleClone = async () => {
    if (!valid || cloning) return
    setError(null)
    const parentDir = await window.api.app.selectDirectory()
    if (!parentDir) return
    setCloning(true)
    try {
      await onClone(url.trim(), parentDir)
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
      if (e.key === 'Enter' && valid) { e.preventDefault(); handleCloneRef.current() }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onCancel, cloning, valid])

  return (
    <div className={styles.overlay} onClick={cloning ? undefined : onCancel}>
      <div className={styles.dialog} onClick={(e) => e.stopPropagation()}>
        <div className={styles.title}>Clone Repository</div>

        <div className={styles.fieldGroup}>
          <input
            className={styles.input}
            value={url}
            onChange={(e) => { setUrl(e.target.value); setError(null) }}
            placeholder="https://github.com/user/repo.git"
            autoFocus
            disabled={cloning}
            data-testid="clone-url-input"
          />
        </div>

        {error && <div className={styles.error}>{error}</div>}

        <div className={styles.actions}>
          <button className={styles.cancelBtn} onClick={onCancel} disabled={cloning}>
            Cancel
          </button>
          <button
            className={styles.confirmBtn}
            onClick={handleClone}
            disabled={!valid || cloning}
            data-testid="clone-confirm-btn"
          >
            {cloning ? 'Cloning...' : 'Clone'}
          </button>
        </div>
      </div>
    </div>
  )
}
