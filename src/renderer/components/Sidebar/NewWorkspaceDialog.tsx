import { useState, useCallback, useEffect } from 'react'
import styles from './NewWorkspaceDialog.module.css'

interface Props {
  defaultName: string
  onConfirm: (name: string) => void
  onCancel: () => void
}

export function NewWorkspaceDialog({ defaultName, onConfirm, onCancel }: Props) {
  const [name, setName] = useState(defaultName)

  const handleSubmit = useCallback(() => {
    const trimmed = name.trim()
    if (trimmed) onConfirm(trimmed)
  }, [name, onConfirm])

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
        <div className={styles.title}>New Workspace</div>

        <label className={styles.label}>Name</label>
        <input
          className={styles.input}
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoFocus
        />

        <div className={styles.typeRow}>
          <span className={styles.typeLabel}>Type</span>
          <span className={styles.typeBadge}>Base</span>
          <span className={styles.typeDisabled}>Worktree (coming soon)</span>
        </div>

        <div className={styles.actions}>
          <button className={styles.cancelBtn} onClick={onCancel}>Cancel</button>
          <button className={styles.confirmBtn} onClick={handleSubmit}>Create</button>
        </div>
      </div>
    </div>
  )
}
