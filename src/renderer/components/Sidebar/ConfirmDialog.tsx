import { useCallback, useEffect, useState } from 'react'
import styles from './ConfirmDialog.module.css'

interface Props {
  title: string
  message: string
  confirmLabel?: string
  onConfirm: () => void
  onCancel: () => void
  destructive?: boolean
  checkbox?: { label: string; defaultChecked?: boolean; onChange: (checked: boolean) => void }
}

export function ConfirmDialog({ title, message, confirmLabel = 'Delete', onConfirm, onCancel, destructive = false, checkbox }: Props) {
  const [checked, setChecked] = useState(checkbox?.defaultChecked ?? false)
  const handleKeyDown = useCallback((e: KeyboardEvent) => {
    if (e.key === 'Escape') onCancel()
    if (e.key === 'Enter') onConfirm()
  }, [onConfirm, onCancel])

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [handleKeyDown])

  return (
    <div className={styles.overlay} onClick={onCancel}>
      <div className={styles.dialog} onClick={(e) => e.stopPropagation()} data-testid="confirm-dialog">
        <div className={styles.title}>{title}</div>
        <div className={styles.message}>{message}</div>
        {checkbox && (
          <label className={`${styles.checkbox} ${checked ? styles.checkboxChecked : ''}`}>
            <input
              type="checkbox"
              checked={checked}
              onChange={(e) => { setChecked(e.target.checked); checkbox.onChange(e.target.checked) }}
            />
            {checkbox.label}
          </label>
        )}
        <div className={styles.actions}>
          <button className={styles.cancelBtn} onClick={onCancel} data-testid="cancel-btn">Cancel</button>
          <button
            className={destructive ? styles.destructiveBtn : styles.confirmBtn}
            onClick={onConfirm}
            autoFocus
            data-testid="confirm-btn"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
