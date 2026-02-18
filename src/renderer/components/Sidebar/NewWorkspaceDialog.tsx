import { useState, useRef, useEffect } from 'react'
import styles from './NewWorkspaceDialog.module.css'

interface Props {
  defaultName: string
  isGitRepo: boolean
  projectPath: string
  onConfirmBase: (name: string) => void
  onConfirmWorktree: (name: string, branch: string, newBranch: boolean) => Promise<void>
  onCancel: () => void
}

export function NewWorkspaceDialog({ defaultName, isGitRepo, projectPath, onConfirmBase, onConfirmWorktree, onCancel }: Props) {
  const [name, setName] = useState(defaultName)
  const [type, setType] = useState<'base' | 'worktree'>('base')
  const [branchMode, setBranchMode] = useState<'new' | 'existing'>('new')
  const [branchName, setBranchName] = useState('')
  const [existingBranch, setExistingBranch] = useState<string | null>(null)
  const [branches, setBranches] = useState<string[]>([])
  const [loadingBranches, setLoadingBranches] = useState(false)
  const [branchDropdownOpen, setBranchDropdownOpen] = useState(false)
  const [creating, setCreating] = useState(false)

  const stateRef = useRef({ name, type, branchMode, branchName, existingBranch })
  stateRef.current = { name, type, branchMode, branchName, existingBranch }

  // Load branches when worktree type is selected
  useEffect(() => {
    if (type !== 'worktree' || !isGitRepo || !projectPath) return
    let cancelled = false
    setLoadingBranches(true)
    window.api.git.getBranches(projectPath)
      .then((result) => {
        if (cancelled) return
        setBranches(result)
        if (result.length > 0 && !existingBranch) setExistingBranch(result[0])
      })
      .catch(() => {})
      .finally(() => { if (!cancelled) setLoadingBranches(false) })
    return () => { cancelled = true }
  }, [type, isGitRepo, projectPath])

  const canConfirm = () => {
    const s = stateRef.current
    if (!s.name.trim()) return false
    if (s.type === 'worktree') {
      if (s.branchMode === 'new' && !s.branchName.trim()) return false
      if (s.branchMode === 'existing' && !s.existingBranch) return false
    }
    return true
  }

  const handleConfirm = async () => {
    const s = stateRef.current
    const trimmedName = s.name.trim()
    if (!trimmedName) return
    if (s.type === 'base') {
      onConfirmBase(trimmedName)
    } else {
      const branch = s.branchMode === 'new' ? s.branchName.trim() : s.existingBranch
      if (!branch) return
      setCreating(true)
      try {
        await onConfirmWorktree(trimmedName, branch, s.branchMode === 'new')
      } finally {
        setCreating(false)
      }
    }
  }

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (creating) return
      if (e.key === 'Escape') onCancel()
      if (e.key === 'Enter' && (e.target as HTMLElement)?.tagName === 'INPUT') {
        if (canConfirm()) handleConfirm()
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onCancel, creating])

  return (
    <div className={styles.overlay} onClick={creating ? undefined : onCancel}>
      <div className={styles.dialog} onClick={(e) => e.stopPropagation()} data-testid="new-workspace-dialog">
        <div className={styles.title}>New Workspace</div>

        <div className={styles.fieldGroup}>
          <label className={styles.label}>Name</label>
          <input
            className={styles.input}
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoFocus
            disabled={creating}
            data-testid="workspace-name-input"
          />
        </div>

        <div className={styles.typeRow}>
          <span className={styles.typeLabel}>Type</span>
          <div className={styles.typeToggle}>
            <button
              className={`${styles.typeButton} ${type === 'base' ? styles.typeButtonActive : ''}`}
              onClick={() => setType('base')}
              disabled={creating}
            >
              Base
            </button>
            <button
              className={`${styles.typeButton} ${type === 'worktree' ? styles.typeButtonActive : ''} ${!isGitRepo ? styles.typeButtonDisabled : ''}`}
              onClick={() => { if (isGitRepo) setType('worktree') }}
              disabled={!isGitRepo || creating}
              title={!isGitRepo ? 'Worktrees require a git repository' : ''}
              data-testid="workspace-type-worktree"
            >
              Worktree
            </button>
          </div>
        </div>

        {type === 'worktree' && (
          <div className={styles.branchSection}>
            <div className={styles.typeRow}>
              <span className={styles.typeLabel}>Branch</span>
              <div className={styles.typeToggle}>
                <button
                  className={`${styles.typeButton} ${branchMode === 'new' ? styles.typeButtonActive : ''}`}
                  onClick={() => setBranchMode('new')}
                  disabled={creating}
                >
                  New
                </button>
                <button
                  className={`${styles.typeButton} ${branchMode === 'existing' ? styles.typeButtonActive : ''}`}
                  onClick={() => setBranchMode('existing')}
                  disabled={creating}
                  data-testid="branch-mode-existing"
                >
                  Existing
                </button>
              </div>
            </div>

            {branchMode === 'new' && (
              <input
                className={styles.input}
                value={branchName}
                onChange={(e) => setBranchName(e.target.value)}
                placeholder="feature/my-branch"
                disabled={creating}
              />
            )}

            {branchMode === 'existing' && (
              loadingBranches ? (
                <div className={styles.loadingText}>Loading branches...</div>
              ) : (
                <div className={styles.branchSelect}>
                  <button
                    className={styles.branchSelectTrigger}
                    onClick={() => setBranchDropdownOpen(!branchDropdownOpen)}
                    data-testid="branch-dropdown-trigger"
                  >
                    <span className={styles.branchSelectValue}>
                      {existingBranch ?? 'Select branch'}
                    </span>
                    <span className={styles.branchSelectChevron}>&#9662;</span>
                  </button>
                  {branchDropdownOpen && (
                    <>
                      <div className={styles.branchDropdownBackdrop} onClick={() => setBranchDropdownOpen(false)} />
                      <div className={styles.branchDropdown}>
                        {branches.map((b) => (
                          <div
                            key={b}
                            className={`${styles.branchItem} ${existingBranch === b ? styles.branchItemSelected : ''}`}
                            onClick={() => { setExistingBranch(b); setBranchDropdownOpen(false) }}
                            data-testid="branch-dropdown-item"
                          >
                            {b}
                          </div>
                        ))}
                        {branches.length === 0 && (
                          <div className={styles.loadingText}>No branches found</div>
                        )}
                      </div>
                    </>
                  )}
                </div>
              )
            )}
          </div>
        )}

        <div className={styles.actions}>
          <button className={styles.cancelBtn} onClick={onCancel} disabled={creating} data-testid="cancel-btn">Cancel</button>
          <button
            className={styles.confirmBtn}
            onClick={handleConfirm}
            disabled={!canConfirm() || creating}
            data-testid="workspace-create-btn"
          >
            {creating ? 'Creating...' : 'Create'}
          </button>
        </div>
      </div>
    </div>
  )
}
