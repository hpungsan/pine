import { Allotment } from 'allotment'
import 'allotment/dist/style.css'
import { useAppStore } from './store/app-store'
import { Sidebar } from './components/Sidebar/Sidebar'
import { TabBar } from './components/TabBar/TabBar'
import { TerminalPanel } from './components/Terminal/TerminalPanel'
import { SettingsPanel } from './components/Sidebar/SettingsPanel'
import { BottomPanel } from './components/BottomPanel/BottomPanel'
import { useShortcuts } from './hooks/useShortcuts'
import styles from './App.module.css'

export function App() {
  const workspaces = useAppStore((s) => s.workspaces)
  const activeProjectId = useAppStore((s) => s.activeProjectId)
  const activeAgentId = useAppStore((s) => s.activeAgentId)
  const settingsOpen = useAppStore((s) => s.settingsOpen)
  const bottomPanelOpen = useAppStore((s) => s.bottomPanelOpen)
  const hasBottomShells = useAppStore((s) => s.bottomShells.length > 0)

  useShortcuts()

  const allAgents = workspaces.flatMap((ws) => ws.agents)
  const agentsWithPty = allAgents.filter((a) => a.ptyId)
  const hasActiveTerminal = agentsWithPty.some((a) => a.attached && a.id === activeAgentId)

  return (
    <Allotment>
      <Allotment.Pane minSize={160} maxSize={400} preferredSize={220}>
        <Sidebar />
      </Allotment.Pane>
      <Allotment.Pane>
        <div className={styles.center}>
          <TabBar />
          <Allotment vertical className={styles.splitArea}>
            <Allotment.Pane minSize={100}>
              <div className={styles.terminalArea}>
                {agentsWithPty.map((agent) => (
                  <TerminalPanel
                    key={agent.ptyId!}
                    ptyId={agent.ptyId!}
                    active={!settingsOpen && agent.attached && agent.id === activeAgentId}
                    mode="agent"
                  />
                ))}

                {settingsOpen && <SettingsPanel />}

                {!settingsOpen && !hasActiveTerminal && (
                  <div className={styles.welcome} data-testid="welcome-message">
                    {!activeProjectId && (
                      <>
                        <div className={styles.welcomeTitle}>pine</div>
                        <div className={styles.welcomeHint}>
                          Open a project to get started.
                        </div>
                      </>
                    )}
                    {activeProjectId && allAgents.length === 0 && (
                      <>
                        <div className={styles.welcomeTitle}>pine</div>
                        <div className={styles.welcomeHint}>
                          Add an agent to start a Claude Code session.
                        </div>
                      </>
                    )}
                    {activeProjectId && allAgents.length > 0 && (
                      <div className={styles.welcomeHint}>
                        Click an agent to resume and reattach its session.
                      </div>
                    )}
                    <div className={styles.shortcutHint}>
                      <span className={`${styles.kbd} ${styles.kbdSymbol}`}>⌘</span>
                      <span className={styles.kbd}>J</span>
                      {' '}toggle shell
                    </div>
                  </div>
                )}
              </div>
            </Allotment.Pane>
            {hasBottomShells && (
              <Allotment.Pane visible={bottomPanelOpen} minSize={80} preferredSize={200}>
                <BottomPanel />
              </Allotment.Pane>
            )}
          </Allotment>
        </div>
      </Allotment.Pane>
    </Allotment>
  )
}
