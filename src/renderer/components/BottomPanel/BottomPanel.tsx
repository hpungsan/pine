import { useCallback } from 'react'
import { useAppStore } from '../../store/app-store'
import { TerminalPanel } from '../Terminal/TerminalPanel'
import styles from './BottomPanel.module.css'

export function BottomPanel() {
  const bottomShells = useAppStore((s) => s.bottomShells)
  const activeBottomShellId = useAppStore((s) => s.activeBottomShellId)
  const setActiveBottomShell = useAppStore((s) => s.setActiveBottomShell)
  const addBottomShell = useAppStore((s) => s.addBottomShell)
  const removeBottomShell = useAppStore((s) => s.removeBottomShell)

  const handleClose = useCallback(
    (e: React.MouseEvent, shellId: string) => {
      e.stopPropagation()
      removeBottomShell(shellId)
    },
    [removeBottomShell]
  )

  return (
    <div className={styles.bottomPanel}>
      <div className={styles.bottomTabBar}>
        <div className={styles.tabList}>
          {bottomShells.map((shell) => (
            <div
              key={shell.id}
              className={`${styles.tab} ${shell.id === activeBottomShellId ? styles.active : ''}`}
              onClick={() => setActiveBottomShell(shell.id)}
            >
              <span className={styles.tabTitle}>{shell.name}</span>
              <button
                className={styles.closeButton}
                onClick={(e) => handleClose(e, shell.id)}
              >
                ✕
              </button>
            </div>
          ))}
        </div>
        <button className={styles.addButton} onClick={addBottomShell} data-testid="add-shell-btn">
          +
        </button>
        <div className={styles.spacer} />
      </div>
      <div className={styles.terminalArea}>
        {bottomShells.map((shell) => (
          <TerminalPanel
            key={shell.ptyId}
            ptyId={shell.ptyId}
            active={shell.id === activeBottomShellId}
            mode="shell"
          />
        ))}
      </div>
    </div>
  )
}
