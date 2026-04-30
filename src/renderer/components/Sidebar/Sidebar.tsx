import { useState, useCallback, useMemo, useRef, useEffect } from 'react'
import { useAppStore, isRecentlyNotified } from '../../store/app-store'
import { AgentMenu } from './AgentMenu'
import { NewAgentDialog } from './NewAgentDialog'
import { NewWorkspaceDialog } from './NewWorkspaceDialog'
import { CloneDialog } from './CloneDialog'
import { GhCloneDialog } from './GhCloneDialog'
import { ConfirmDialog } from './ConfirmDialog'
import styles from './Sidebar.module.css'

export function Sidebar() {
  const projects = useAppStore((s) => s.projects)
  const activeProjectId = useAppStore((s) => s.activeProjectId)
  const projectName = useAppStore((s) => s.projectName)
  const projectPath = useAppStore((s) => s.projectPath)
  const projectIsGit = useAppStore((s) => s.projectIsGit)
  const workspaces = useAppStore((s) => s.workspaces)
  const activeAgentId = useAppStore((s) => s.activeAgentId)
  const openProject = useAppStore((s) => s.openProject)
  const switchProject = useAppStore((s) => s.switchProject)
  const removeProject = useAppStore((s) => s.removeProject)
  const removeWorkspace = useAppStore((s) => s.removeWorkspace)
  const renameWorkspace = useAppStore((s) => s.renameWorkspace)
  const toggleWorkspaceCollapsed = useAppStore((s) => s.toggleWorkspaceCollapsed)
  const addAgent = useAppStore((s) => s.addAgent)
  const removeAgent = useAppStore((s) => s.removeAgent)
  const renameAgent = useAppStore((s) => s.renameAgent)
  const resumeAgent = useAppStore((s) => s.resumeAgent)
  const reattachAgent = useAppStore((s) => s.reattachAgent)
  const stopAgent = useAppStore((s) => s.stopAgent)
  const importAgent = useAppStore((s) => s.importAgent)
  const setActiveAgent = useAppStore((s) => s.setActiveAgent)
  const confirmDialog = useAppStore((s) => s.confirmDialog)
  const showConfirmDialog = useAppStore((s) => s.showConfirmDialog)
  const dismissConfirmDialog = useAppStore((s) => s.dismissConfirmDialog)

  const settingsOpen = useAppStore((s) => s.settingsOpen)
  const toggleSettings = useAppStore((s) => s.toggleSettings)

  const [editingId, setEditingId] = useState<string | null>(null)
  const [newAgentWorkspaceId, setNewAgentWorkspaceId] = useState<string | null>(null)
  const [showNewWorkspace, setShowNewWorkspace] = useState(false)
  const [showClone, setShowClone] = useState(false)
  const [showGhClone, setShowGhClone] = useState(false)
  const [ghAvailable, setGhAvailable] = useState(false)
  const [projectDropdownOpen, setProjectDropdownOpen] = useState(false)
  const [expandedBranchId, setExpandedBranchId] = useState<string | null>(null)

  useEffect(() => {
    window.api.gh.available().then(setGhAvailable)
  }, [])

  const handleOpenProject = useCallback(async () => {
    setProjectDropdownOpen(false)
    const dir = await window.api.app.selectDirectory()
    if (dir) await openProject(dir)
  }, [openProject])

  const handleClone = useCallback(async (url: string, parentDir: string) => {
    const clonedPath = await window.api.git.clone(url, parentDir)
    await openProject(clonedPath)
  }, [openProject])

  const handleAgentClick = useCallback((agent: { id: string; status: 'alive' | 'dead'; attached: boolean }) => {
    if (agent.status === 'dead') {
      resumeAgent(agent.id)
    } else if (agent.status === 'alive' && !agent.attached) {
      reattachAgent(agent.id)
    } else {
      setActiveAgent(agent.id)
    }
  }, [resumeAgent, reattachAgent, setActiveAgent])

  const deleteSessionRef = useRef(false)

  const handleRemoveAgent = useCallback((agentId: string, agentName: string) => {
    deleteSessionRef.current = false
    showConfirmDialog({
      title: 'Remove Agent',
      message: `Remove agent "${agentName}"? This will kill the process if running.`,
      confirmLabel: 'Remove',
      destructive: true,
      checkbox: {
        label: 'Also delete session data',
        onChange: (checked) => { deleteSessionRef.current = checked },
      },
      onConfirm: () => { removeAgent(agentId, deleteSessionRef.current); dismissConfirmDialog() },
    })
  }, [removeAgent, showConfirmDialog, dismissConfirmDialog])

  const deleteFromDiskRef = useRef(false)

  const handleDeleteWorkspace = useCallback((e: React.MouseEvent, workspaceId: string, workspaceName: string, agentCount: number) => {
    e.stopPropagation()
    if (e.shiftKey) {
      removeWorkspace(workspaceId)
      return
    }
    const ws = workspaces.find((w) => w.id === workspaceId)
    const isWorktree = ws?.type === 'worktree'
    const agentNote = agentCount > 0 ? ` and its ${agentCount} agent${agentCount > 1 ? 's' : ''}` : ''
    if (isWorktree) {
      deleteFromDiskRef.current = false
      showConfirmDialog({
        title: 'Remove Workspace',
        message: `Remove worktree workspace "${workspaceName}"${agentNote}?`,
        confirmLabel: 'Remove',
        destructive: false,
        checkbox: {
          label: 'Also delete files and sessions from disk',
          onChange: (checked) => { deleteFromDiskRef.current = checked },
        },
        onConfirm: () => { removeWorkspace(workspaceId, deleteFromDiskRef.current); dismissConfirmDialog() },
      })
    } else {
      showConfirmDialog({
        title: 'Delete Workspace',
        message: `Delete workspace "${workspaceName}"${agentNote}?`,
        confirmLabel: 'Delete',
        destructive: true,
        onConfirm: () => { removeWorkspace(workspaceId); dismissConfirmDialog() },
      })
    }
  }, [workspaces, removeWorkspace, showConfirmDialog, dismissConfirmDialog])

  const handleRemoveProject = useCallback((e: React.MouseEvent, projectId: string, name: string) => {
    e.stopPropagation()
    setProjectDropdownOpen(false)
    showConfirmDialog({
      title: 'Remove Project',
      message: `Remove project "${name}" from Pine? This does not delete any files on disk.`,
      confirmLabel: 'Remove',
      destructive: true,
      onConfirm: () => { removeProject(projectId); dismissConfirmDialog() },
    })
  }, [removeProject, showConfirmDialog, dismissConfirmDialog])

  const agentCount = workspaces.reduce((sum, w) => sum + w.agents.length, 0)
  const defaultAgentName = `Agent ${agentCount + 1}`

  const existingSessionIds = useMemo(
    () => new Set(workspaces.flatMap((ws) => ws.agents.map((a) => a.sessionId))),
    [workspaces]
  )

  return (
    <div className={styles.sidebar}>
      {/* Project selector header */}
      <div className={styles.titleArea}>
        <div className={styles.titleDragRegion} />
        <div className={styles.projectSelector}>
          <div className={styles.projectBar}>
            <span className={styles.projectName} data-testid="project-name">
              {projectName ?? 'No project'}
            </span>
            <button
              className={styles.dropdownTrigger}
              onClick={() => setProjectDropdownOpen(!projectDropdownOpen)}
              title="Switch project"
              data-testid="project-dropdown"
            >
              &#9662;
            </button>
          </div>
          {projectDropdownOpen && (
            <>
              <div className={styles.dropdownBackdrop} onClick={() => setProjectDropdownOpen(false)} />
              <div className={styles.dropdown}>
                {projects.map((p) => (
                  <div
                    key={p.id}
                    className={`${styles.dropdownItem} ${p.id === activeProjectId ? styles.dropdownItemActive : ''}`}
                    onClick={() => { switchProject(p.id); setProjectDropdownOpen(false) }}
                    data-testid="project-dropdown-item"
                  >
                    <span className={styles.dropdownItemName}>{p.name}</span>
                    <button
                      className={styles.dropdownItemDelete}
                      onClick={(e) => handleRemoveProject(e, p.id, p.name)}
                      title="Remove project"
                      data-testid="project-remove-btn"
                    >
                      ✕
                    </button>
                  </div>
                ))}
                <button className={styles.dropdownAction} onClick={handleOpenProject}>
                  Open Project...
                </button>
                <button
                  className={styles.dropdownAction}
                  onClick={() => { setProjectDropdownOpen(false); setShowClone(true) }}
                  data-testid="clone-repo-btn"
                >
                  Clone Repository...
                </button>
                {ghAvailable && (
                  <button
                    className={styles.dropdownAction}
                    onClick={() => { setProjectDropdownOpen(false); setShowGhClone(true) }}
                    data-testid="gh-clone-btn"
                  >
                    Clone from GitHub...
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      <div className={styles.workspaceList}>
        {!activeProjectId && (
          <div className={styles.emptyState}>
            <div className={styles.emptyTitle}>Open a project</div>
            <div className={styles.emptyHint}>Select a directory to get started.</div>
            <button className={styles.openProjectBtn} onClick={handleOpenProject}>
              Open Project
            </button>
            <button
              className={styles.cloneProjectBtn}
              onClick={() => setShowClone(true)}
              data-testid="clone-repo-empty-btn"
            >
              Clone Repository
            </button>
            {ghAvailable && (
              <button
                className={styles.cloneProjectBtn}
                onClick={() => setShowGhClone(true)}
                data-testid="gh-clone-empty-btn"
              >
                Clone from GitHub
              </button>
            )}
          </div>
        )}

        {activeProjectId && workspaces.length === 0 && (
          <div className={styles.emptyState}>
            No workspaces yet. Create one to get started.
          </div>
        )}

        {workspaces.map((workspace) => (
          <div key={workspace.id} className={styles.workspaceSection}>
            <div
              className={styles.workspaceHeader}
              onClick={() => toggleWorkspaceCollapsed(workspace.id)}
              data-testid="workspace-header"
            >
              <span className={`${styles.chevron} ${!workspace.collapsed ? styles.chevronOpen : ''}`}>
                &#9654;
              </span>
              {workspace.branch && (
                <span
                  className={`${styles.branchIcon} ${expandedBranchId === workspace.id ? styles.branchIconActive : ''}`}
                  onClick={(e) => {
                    e.stopPropagation()
                    setExpandedBranchId(expandedBranchId === workspace.id ? null : workspace.id)
                  }}
                  title={workspace.branch}
                >
                  <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                    <path d="M5 2v12M5 8c0-3 6-5 6-2" />
                  </svg>
                </span>
              )}
              {workspace.type === 'worktree' && (
                <span className={styles.worktreeBadge}>wt</span>
              )}
              {editingId === workspace.id ? (
                <input
                  className={styles.editInput}
                  defaultValue={workspace.name}
                  autoFocus
                  ref={(el) => { if (el) el.select() }}
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur()
                    if (e.key === 'Escape') { setEditingId(null) }
                  }}
                  onBlur={(e) => {
                    const val = e.currentTarget.value.trim()
                    if (val && val !== workspace.name) renameWorkspace(workspace.id, val)
                    setEditingId(null)
                  }}
                />
              ) : (
                <span
                  className={`${styles.workspaceName} ${workspace.pathMissing ? styles.pathMissingName : ''}`}
                  title={workspace.pathMissing ? `Directory missing: ${workspace.path}` : workspace.branch ? `${workspace.name} (${workspace.branch})` : workspace.name}
                  onDoubleClick={(e) => { e.stopPropagation(); setEditingId(workspace.id) }}
                >
                  {workspace.name}
                </span>
              )}
              {workspace.branchMerged && !workspace.pathMissing && (
                <span className={styles.branchMergedBadge} title="Branch has been merged into the default branch">merged</span>
              )}
              {workspace.branchMissing && (
                <span className={styles.branchMissing} title="Branch no longer exists">!</span>
              )}
              <button
                className={styles.deleteBtn}
                onClick={(e) => handleDeleteWorkspace(e, workspace.id, workspace.name, workspace.agents.length)}
                title="Delete workspace"
                data-testid="workspace-delete-btn"
              >
                &#10005;
              </button>
            </div>
            {expandedBranchId === workspace.id && workspace.branch && (
              <div className={styles.branchRow}>
                <span className={styles.branchName}>{workspace.branch}</span>
                {workspace.branchMerged && !workspace.pathMissing && (
                  <> <span className={styles.branchMergedBadge}>merged</span></>
                )}
              </div>
            )}

            {!workspace.collapsed && (
              <div className={`${styles.agentList} ${workspace.pathMissing ? styles.pathMissingAgentList : ''}`}>
                {workspace.agents.map((agent) => {
                  const isActive = !settingsOpen && agent.id === activeAgentId
                  const dotClass = agent.status === 'dead'
                    ? styles.dead
                    : isActive
                    ? styles.activeTab
                    : agent.activity === 'running'
                    ? styles.running
                    : isRecentlyNotified(agent.id)
                    ? styles.needsAttention
                    : styles.idle
                  return (
                    <div
                      key={agent.id}
                      className={`${styles.agentItem} ${agent.id === activeAgentId ? styles.active : ''}`}
                      onClick={() => handleAgentClick(agent)}
                      data-testid="agent-item"
                    >
                      <span className={`${styles.statusDot} ${dotClass}`} />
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
                      <AgentMenu
                        agent={agent}
                        triggerClassName={styles.overflowBtn}
                        onRename={() => setEditingId(agent.id)}
                        onStop={() => stopAgent(agent.id)}
                        onRemove={() => handleRemoveAgent(agent.id, agent.name)}
                        onCopySessionId={() => navigator.clipboard.writeText(agent.sessionId)}
                      />
                    </div>
                  )
                })}

                {!workspace.pathMissing && (
                  <button
                    className={styles.addBtn}
                    onClick={() => setNewAgentWorkspaceId(workspace.id)}
                    data-testid="new-agent-btn"
                  >
                    <span className={styles.addIcon}>+</span>
                    New agent
                  </button>
                )}
              </div>
            )}
          </div>
        ))}
      </div>

      <div className={styles.bottomActions}>
        {activeProjectId && (
          <button
            className={styles.addBtn}
            onClick={() => setShowNewWorkspace(true)}
            data-testid="new-workspace-btn"
          >
            <span className={styles.addIcon}>+</span>
            New workspace
          </button>
        )}
        <button
          className={`${styles.addBtn} ${settingsOpen ? styles.settingsActive : ''}`}
          onClick={toggleSettings}
          data-testid="settings-btn"
        >
          <span className={styles.addIcon}>&#9881;</span>
          Settings
        </button>
      </div>

      {newAgentWorkspaceId && (
        <NewAgentDialog
          defaultName={defaultAgentName}
          workspacePath={workspaces.find((w) => w.id === newAgentWorkspaceId)?.path ?? ''}
          existingSessionIds={existingSessionIds}
          onConfirm={(name) => {
            addAgent(newAgentWorkspaceId, name)
            setNewAgentWorkspaceId(null)
          }}
          onImport={(name, sessionId) => {
            importAgent(newAgentWorkspaceId, name, sessionId)
            setNewAgentWorkspaceId(null)
          }}
          onCancel={() => setNewAgentWorkspaceId(null)}
        />
      )}

      {showNewWorkspace && (
        <NewWorkspaceDialog
          defaultName={`Workspace ${workspaces.length + 1}`}
          isGitRepo={projectIsGit}
          projectPath={projectPath ?? ''}
          onConfirmBase={(name) => {
            useAppStore.getState().addWorkspace(name)
            setShowNewWorkspace(false)
          }}
          onConfirmWorktree={async (name, branch, newBranch) => {
            const ok = await useAppStore.getState().addWorktree(name, branch, newBranch)
            if (ok) setShowNewWorkspace(false)
          }}
          onCancel={() => setShowNewWorkspace(false)}
        />
      )}

      {showClone && (
        <CloneDialog
          onClone={handleClone}
          onCancel={() => setShowClone(false)}
        />
      )}

      {showGhClone && (
        <GhCloneDialog
          onClone={handleClone}
          onCancel={() => setShowGhClone(false)}
        />
      )}

      {confirmDialog && (
        <ConfirmDialog
          title={confirmDialog.title}
          message={confirmDialog.message}
          confirmLabel={confirmDialog.confirmLabel}
          destructive={confirmDialog.destructive}
          checkbox={confirmDialog.checkbox}
          onConfirm={confirmDialog.onConfirm}
          onCancel={dismissConfirmDialog}
        />
      )}
    </div>
  )
}
