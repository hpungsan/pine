import { useState, useRef, useCallback } from 'react'
import { useAppStore } from '../../store/app-store'
import { NewAgentDialog } from './NewAgentDialog'
import { ConfirmDialog } from './ConfirmDialog'
import styles from './Sidebar.module.css'

export function Sidebar() {
  const groups = useAppStore((s) => s.groups)
  const activeAgentId = useAppStore((s) => s.activeAgentId)
  const addGroup = useAppStore((s) => s.addGroup)
  const removeGroup = useAppStore((s) => s.removeGroup)
  const renameGroup = useAppStore((s) => s.renameGroup)
  const toggleGroupCollapsed = useAppStore((s) => s.toggleGroupCollapsed)
  const addAgent = useAppStore((s) => s.addAgent)
  const removeAgent = useAppStore((s) => s.removeAgent)
  const renameAgent = useAppStore((s) => s.renameAgent)
  const resumeAgent = useAppStore((s) => s.resumeAgent)
  const setActiveAgent = useAppStore((s) => s.setActiveAgent)
  const confirmDialog = useAppStore((s) => s.confirmDialog)
  const showConfirmDialog = useAppStore((s) => s.showConfirmDialog)
  const dismissConfirmDialog = useAppStore((s) => s.dismissConfirmDialog)

  const settingsOpen = useAppStore((s) => s.settingsOpen)
  const toggleSettings = useAppStore((s) => s.toggleSettings)

  const [editingId, setEditingId] = useState<string | null>(null)
  const [newAgentGroupId, setNewAgentGroupId] = useState<string | null>(null)
  const editRef = useRef<string>('')

  const handleAgentClick = useCallback((agentId: string, status: 'alive' | 'dead') => {
    if (status === 'dead') {
      resumeAgent(agentId)
    }
    setActiveAgent(agentId)
  }, [resumeAgent, setActiveAgent])

  const handleDeleteAgent = useCallback((e: React.MouseEvent, agentId: string, agentName: string) => {
    e.stopPropagation()
    if (e.shiftKey) {
      removeAgent(agentId)
      return
    }
    showConfirmDialog({
      title: 'Delete Agent',
      message: `Delete agent "${agentName}"? This will kill the process if running.`,
      confirmLabel: 'Delete',
      destructive: true,
      onConfirm: () => { removeAgent(agentId); dismissConfirmDialog() },
    })
  }, [removeAgent, showConfirmDialog, dismissConfirmDialog])

  const handleDeleteGroup = useCallback((e: React.MouseEvent, groupId: string, groupName: string, agentCount: number) => {
    e.stopPropagation()
    if (e.shiftKey) {
      removeGroup(groupId)
      return
    }
    showConfirmDialog({
      title: 'Delete Group',
      message: `Delete group "${groupName}"${agentCount > 0 ? ` and its ${agentCount} agent${agentCount > 1 ? 's' : ''}` : ''}?`,
      confirmLabel: 'Delete',
      destructive: true,
      onConfirm: () => { removeGroup(groupId); dismissConfirmDialog() },
    })
  }, [removeGroup, showConfirmDialog, dismissConfirmDialog])

  const agentCount = groups.reduce((sum, g) => sum + g.agents.length, 0)
  const defaultAgentName = `Agent ${agentCount + 1}`
  const homeDir = window.api.app.getHomeDir()

  return (
    <div className={styles.sidebar}>
      <div className={styles.titleArea} />

      <div className={styles.groupList}>
        {groups.length === 0 && (
          <div className={styles.emptyState}>
            No groups yet. Create one to get started.
          </div>
        )}

        {groups.map((group) => (
          <div key={group.id} className={styles.groupSection}>
            <div
              className={styles.groupHeader}
              onClick={() => toggleGroupCollapsed(group.id)}
            >
              <span className={`${styles.chevron} ${!group.collapsed ? styles.chevronOpen : ''}`}>
                ▶
              </span>
              {editingId === group.id ? (
                <input
                  className={styles.editInput}
                  defaultValue={group.name}
                  autoFocus
                  ref={(el) => { if (el) el.select() }}
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur()
                    if (e.key === 'Escape') { setEditingId(null) }
                  }}
                  onBlur={(e) => {
                    const val = e.currentTarget.value.trim()
                    if (val && val !== group.name) renameGroup(group.id, val)
                    setEditingId(null)
                  }}
                />
              ) : (
                <span
                  className={styles.groupName}
                  onDoubleClick={(e) => { e.stopPropagation(); setEditingId(group.id) }}
                >
                  {group.name}
                </span>
              )}
              <button
                className={styles.deleteBtn}
                onClick={(e) => handleDeleteGroup(e, group.id, group.name, group.agents.length)}
                title="Delete group"
              >
                ✕
              </button>
            </div>

            {!group.collapsed && (
              <div className={styles.agentList}>
                {group.agents.length === 0 && (
                  <div className={styles.emptyHint}>No agents yet</div>
                )}

                {group.agents.map((agent) => (
                  <div
                    key={agent.id}
                    className={`${styles.agentItem} ${agent.id === activeAgentId ? styles.active : ''}`}
                    onClick={() => handleAgentClick(agent.id, agent.status)}
                  >
                    <span className={`${styles.statusDot} ${agent.status === 'alive' ? styles.alive : styles.dead}`} />
                    {editingId === agent.id ? (
                      <input
                        className={styles.editInput}
                        defaultValue={agent.name}
                        autoFocus
                        ref={(el) => { if (el) el.select() }}
                        onClick={(e) => e.stopPropagation()}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') e.currentTarget.blur()
                          if (e.key === 'Escape') setEditingId(null)
                        }}
                        onBlur={(e) => {
                          const val = e.currentTarget.value.trim()
                          if (val && val !== agent.name) renameAgent(agent.id, val)
                          setEditingId(null)
                        }}
                      />
                    ) : (
                      <span
                        className={styles.agentName}
                        onDoubleClick={(e) => { e.stopPropagation(); setEditingId(agent.id) }}
                      >
                        {agent.name}
                      </span>
                    )}
                    <button
                      className={styles.deleteBtn}
                      onClick={(e) => handleDeleteAgent(e, agent.id, agent.name)}
                      title="Delete agent"
                    >
                      ✕
                    </button>
                  </div>
                ))}

                <button
                  className={styles.addBtn}
                  onClick={() => setNewAgentGroupId(group.id)}
                >
                  <span className={styles.addIcon}>+</span>
                  New agent
                </button>
              </div>
            )}
          </div>
        ))}
      </div>

      <div className={styles.bottomActions}>
        <button
          className={styles.addBtn}
          onClick={() => addGroup(`Group ${groups.length + 1}`)}
        >
          <span className={styles.addIcon}>+</span>
          New group
        </button>
        <button
          className={`${styles.addBtn} ${settingsOpen ? styles.settingsActive : ''}`}
          onClick={toggleSettings}
        >
          <span className={styles.addIcon}>&#9881;</span>
          Settings
        </button>
      </div>

      {newAgentGroupId && (
        <NewAgentDialog
          defaultName={defaultAgentName}
          defaultCwd={homeDir}
          onConfirm={(name, cwd) => {
            addAgent(newAgentGroupId, name, cwd)
            setNewAgentGroupId(null)
          }}
          onCancel={() => setNewAgentGroupId(null)}
        />
      )}

      {confirmDialog && (
        <ConfirmDialog
          title={confirmDialog.title}
          message={confirmDialog.message}
          confirmLabel={confirmDialog.confirmLabel}
          destructive={confirmDialog.destructive}
          onConfirm={confirmDialog.onConfirm}
          onCancel={dismissConfirmDialog}
        />
      )}
    </div>
  )
}
