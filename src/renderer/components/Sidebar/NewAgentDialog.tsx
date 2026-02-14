import { useState, useCallback, useEffect } from 'react'
import styles from './NewAgentDialog.module.css'

interface Props {
  defaultName: string
  defaultCwd: string
  onConfirm: (name: string, cwd: string) => void
  onCancel: () => void
}

export function NewAgentDialog({ defaultName, defaultCwd, onConfirm, onCancel }: Props) {
  const [name, setName] = useState(defaultName)
  const [cwd, setCwd] = useState(defaultCwd)

  const handleBrowse = useCallback(async () => {
    const dir = await window.api.app.selectDirectory()
    if (dir) setCwd(dir)
  }, [])

  const handleSubmit = useCallback(() => {
    const trimmed = name.trim()
    if (trimmed && cwd) onConfirm(trimmed, cwd)
  }, [name, cwd, onConfirm])

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel()
      if (e.key === 'Enter') handleSubmit()
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onCancel, handleSubmit])

  return (
    <div className={styles.overlay} onClick={onCancel}>
      <div className={styles.dialog} onClick={(e) => e.stopPropagation()}>
        <div className={styles.title}>New Agent</div>

        <label className={styles.label}>Name</label>
        <input
          className={styles.input}
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoFocus
        />

        <label className={styles.label}>Working Directory</label>
        <div className={styles.cwdRow}>
          <span className={styles.cwdPath}>{cwd || 'Select...'}</span>
          <button className={styles.browseBtn} onClick={handleBrowse}>Browse</button>
        </div>

        <div className={styles.actions}>
          <button className={styles.cancelBtn} onClick={onCancel}>Cancel</button>
          <button className={styles.confirmBtn} onClick={handleSubmit}>Create</button>
        </div>
      </div>
    </div>
  )
}
