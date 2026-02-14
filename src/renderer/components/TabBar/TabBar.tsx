import { useCallback } from 'react'
import { useAppStore } from '../../store/app-store'
import styles from './TabBar.module.css'

export function TabBar() {
  const workspaces = useAppStore((s) => s.workspaces)
  const activeAgentId = useAppStore((s) => s.activeAgentId)
  const settingsOpen = useAppStore((s) => s.settingsOpen)
  const setActiveAgent = useAppStore((s) => s.setActiveAgent)
  const toggleSettings = useAppStore((s) => s.toggleSettings)
  const closeTab = useAppStore((s) => s.closeTab)

  const attachedAgents = workspaces.flatMap((ws) => ws.agents).filter((a) => a.ptyId && a.attached)

  const handleClose = useCallback(
    (e: React.MouseEvent, agentId: string) => {
      e.stopPropagation()
      closeTab(agentId)
    },
    [closeTab]
  )

  return (
    <div className={styles.tabBar}>
      <div className={styles.tabList}>
        {attachedAgents.map((agent) => (
          <div
            key={agent.id}
            className={`${styles.tab} ${!settingsOpen && agent.id === activeAgentId ? styles.active : ''}`}
            onClick={() => setActiveAgent(agent.id)}
          >
            <span className={styles.statusDot} />
            <span className={styles.tabTitle}>{agent.name}</span>
            <button
              className={styles.closeButton}
              onClick={(e) => handleClose(e, agent.id)}
            >
              ✕
            </button>
          </div>
        ))}

        {settingsOpen && (
          <div
            className={`${styles.tab} ${styles.active}`}
            onClick={toggleSettings}
          >
            <span className={styles.settingsIcon}>⚙</span>
            <span className={styles.tabTitle}>Settings</span>
            <button
              className={styles.closeButton}
              onClick={(e) => { e.stopPropagation(); toggleSettings() }}
            >
              ✕
            </button>
          </div>
        )}
      </div>

      <div className={styles.dragSpacer} />
    </div>
  )
}
