import { useCallback } from 'react'
import { useAppStore, isRecentlyNotified } from '../../store/app-store'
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
        {attachedAgents.map((agent) => {
          const isActive = !settingsOpen && agent.id === activeAgentId
          const dotClass = isActive
            ? styles.activeTab
            : agent.activity === 'running'
            ? styles.running
            : isRecentlyNotified(agent.id)
            ? styles.needsAttention
            : styles.idle
          return (
          <div
            key={agent.id}
            className={`${styles.tab} ${isActive ? styles.active : ''}`}
            onClick={() => setActiveAgent(agent.id)}
            data-testid="agent-tab"
          >
            <span className={`${styles.statusDot} ${dotClass}`} />
            <span className={styles.tabTitle}>{agent.name}</span>
            <button
              className={styles.closeButton}
              onClick={(e) => handleClose(e, agent.id)}
            >
              ✕
            </button>
          </div>
          )
        })}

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
