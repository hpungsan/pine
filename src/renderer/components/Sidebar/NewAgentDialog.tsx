import { useState, useRef, useEffect } from 'react'
import type { SessionInfo, SessionMessage } from '../../store/types'
import { UUID_RE } from '../../../shared/constants'
import styles from './NewAgentDialog.module.css'

function timeAgo(ms: number): string {
  const sec = Math.floor((Date.now() - ms) / 1000)
  if (sec < 60) return 'just now'
  const min = Math.floor(sec / 60)
  if (min < 60) return `${min}m ago`
  const hr = Math.floor(min / 60)
  if (hr < 24) return `${hr}h ago`
  const days = Math.floor(hr / 24)
  return `${days}d ago`
}

interface Props {
  defaultName: string
  workspacePath: string
  existingSessionIds: Set<string>
  onConfirm: (name: string) => void
  onImport: (name: string, sessionId: string) => void
  onCancel: () => void
}

type Mode = 'create' | 'import'

export function NewAgentDialog({ defaultName, workspacePath, existingSessionIds, onConfirm, onImport, onCancel }: Props) {
  const [mode, setMode] = useState<Mode>('create')
  const [name, setName] = useState(defaultName)
  const [sessionId, setSessionId] = useState('')
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null)
  const [sessions, setSessions] = useState<SessionInfo[]>([])
  const [loading, setLoading] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [previewId, setPreviewId] = useState<string | null>(null)
  const [previewMessages, setPreviewMessages] = useState<SessionMessage[]>([])
  const [previewLoading, setPreviewLoading] = useState(false)
  const [sessionExists, setSessionExists] = useState<boolean | null>(null)

  const nameRef = useRef(name)
  nameRef.current = name
  const modeRef = useRef(mode)
  modeRef.current = mode
  const sessionIdRef = useRef(sessionId)
  sessionIdRef.current = sessionId
  const selectedRef = useRef(selectedSessionId)
  selectedRef.current = selectedSessionId
  const sessionExistsRef = useRef(sessionExists)
  sessionExistsRef.current = sessionExists

  const isValidUUID = UUID_RE.test(sessionId)
  const isDuplicate = isValidUUID && existingSessionIds.has(sessionId)
  const pastedValid = sessionId.length > 0 && isValidUUID && !isDuplicate && sessionExists === true
  const activeSessionId = sessionId.length > 0 ? (pastedValid ? sessionId : null) : selectedSessionId
  const canImport = activeSessionId !== null && name.trim().length > 0

  // Check if pasted session exists on disk
  useEffect(() => {
    if (!isValidUUID || isDuplicate || sessionId.length === 0) {
      setSessionExists(null)
      return
    }
    let cancelled = false
    window.api.app.claudeSessionExists(workspacePath, sessionId)
      .then((exists) => { if (!cancelled) setSessionExists(exists) })
      .catch(() => { if (!cancelled) setSessionExists(false) })
    return () => { cancelled = true }
  }, [sessionId, isValidUUID, isDuplicate, workspacePath])

  // Load sessions when switching to import tab
  useEffect(() => {
    if (mode !== 'import' || loaded) return
    let cancelled = false
    setLoading(true)
    window.api.app.listClaudeSessions(workspacePath)
      .then((results) => {
        if (cancelled) return
        setSessions(results)
      })
      .catch(() => {})
      .finally(() => {
        if (cancelled) return
        setLoading(false)
        setLoaded(true)
      })
    return () => { cancelled = true }
  }, [mode, loaded, workspacePath, existingSessionIds])

  // Load preview when previewId changes
  useEffect(() => {
    if (!previewId) return
    let cancelled = false
    setPreviewLoading(true)
    setPreviewMessages([])
    window.api.app.previewClaudeSession(workspacePath, previewId)
      .then((messages) => {
        if (cancelled) return
        setPreviewMessages(messages)
      })
      .catch(() => {})
      .finally(() => {
        if (cancelled) return
        setPreviewLoading(false)
      })
    return () => { cancelled = true }
  }, [previewId, workspacePath])

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (previewId) { setPreviewId(null); return }
        onCancel()
      }
      if (e.key === 'Enter' && e.target instanceof HTMLInputElement) {
        const trimmed = nameRef.current.trim()
        if (modeRef.current === 'create') {
          if (trimmed) onConfirm(trimmed)
        } else {
          const pastedId = sessionIdRef.current
          const pastedOk = UUID_RE.test(pastedId) && !existingSessionIds.has(pastedId) && sessionExistsRef.current === true
          const sid = pastedId.length > 0 ? (pastedOk ? pastedId : null) : selectedRef.current
          if (trimmed && sid) onImport(trimmed, sid)
        }
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onConfirm, onImport, onCancel, existingSessionIds, previewId])

  const handleSelectSession = (s: SessionInfo) => {
    if (existingSessionIds.has(s.sessionId)) return
    setSelectedSessionId(s.sessionId)
    setSessionId('')
    const autoName = s.firstMessage
      ? s.firstMessage.slice(0, 40)
      : `Imported ${s.sessionId.slice(0, 8)}`
    setName(autoName)
  }

  const handlePreview = (e: React.MouseEvent, sid: string) => {
    e.stopPropagation()
    setPreviewId((prev) => (prev === sid ? null : sid))
  }

  return (
    <div className={styles.overlay} onClick={onCancel}>
      <div className={`${styles.dialogWrapper} ${previewId ? styles.dialogWrapperExpanded : ''}`} onClick={(e) => e.stopPropagation()}>
        <div className={styles.dialog} data-testid="new-agent-dialog">
          <div className={styles.title}>New Agent</div>

          <div className={styles.modeTabs}>
            <button
              className={`${styles.modeTab} ${mode === 'create' ? styles.modeTabActive : ''}`}
              onClick={() => { setMode('create'); setPreviewId(null) }}
            >
              Create
            </button>
            <button
              className={`${styles.modeTab} ${mode === 'import' ? styles.modeTabActive : ''}`}
              onClick={() => setMode('import')}
            >
              Import
            </button>
          </div>

          <label className={styles.label}>Name</label>
          <input
            className={styles.input}
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoFocus={mode === 'create'}
            data-testid="agent-name-input"
          />

          {mode === 'import' && (
            <>
              <label className={styles.label}>Session ID</label>
              <input
                className={`${styles.input} ${styles.pasteInput} ${sessionId.length > 0 ? (isDuplicate ? styles.pasteInvalid : isValidUUID ? (sessionExists === true ? styles.pasteValid : sessionExists === false ? styles.pasteInvalid : '') : styles.pasteInvalid) : ''}`}
                value={sessionId}
                onChange={(e) => { setSessionId(e.target.value.trim().toLowerCase()); setSelectedSessionId(null); setSessionExists(null) }}
                placeholder="Paste UUID..."
                autoFocus
              />
              {isDuplicate && (
                <span className={styles.helperText}>Already imported</span>
              )}
              {sessionId.length > 0 && !isValidUUID && (
                <span className={styles.helperText}>Invalid UUID format</span>
              )}
              {isValidUUID && !isDuplicate && sessionExists === null && (
                <span className={styles.helperText}>Checking…</span>
              )}
              {isValidUUID && !isDuplicate && sessionExists === false && (
                <span className={styles.helperText}>Session not found on disk</span>
              )}
              {isValidUUID && !isDuplicate && sessionExists === true && (
                <span className={styles.helperTextValid}>Session found</span>
              )}

              <label className={styles.label}>Sessions</label>
              {loading && <span className={styles.loadingText}>Loading sessions...</span>}
              {!loading && loaded && sessions.length === 0 && (
                <span className={styles.emptyText}>No sessions found</span>
              )}
              {!loading && sessions.length > 0 && (
                <div className={styles.sessionList}>
                  {sessions.map((s) => {
                    const imported = existingSessionIds.has(s.sessionId)
                    return (
                      <div
                        key={s.sessionId}
                        className={`${styles.sessionItem} ${imported ? styles.sessionItemImported : ''} ${selectedSessionId === s.sessionId && sessionId.length === 0 ? styles.sessionItemSelected : ''}`}
                        onClick={() => handleSelectSession(s)}
                      >
                        <div className={styles.sessionMeta}>
                          <span className={styles.sessionId}>{s.sessionId.slice(0, 8)}</span>
                          <span className={styles.sessionMetaRight}>
                            {imported
                              ? <span className={styles.sessionBadge}>in project</span>
                              : <>
                                  <span className={styles.sessionTime}>{timeAgo(s.lastModified)}</span>
                                  <span className={styles.metaSep}>&middot;</span>
                                  <button
                                    className={`${styles.previewBtn} ${previewId === s.sessionId ? styles.previewBtnActive : ''}`}
                                    onClick={(e) => handlePreview(e, s.sessionId)}
                                  >
                                    preview
                                  </button>
                                </>
                            }
                          </span>
                        </div>
                        <div className={styles.sessionPreview}>
                          {s.firstMessage || '(no messages)'}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </>
          )}

          <div className={styles.actions}>
            <button className={styles.cancelBtn} onClick={onCancel} data-testid="cancel-btn">Cancel</button>
            {mode === 'create' ? (
              <button
                className={styles.confirmBtn}
                onClick={() => { const t = name.trim(); if (t) onConfirm(t) }}
                disabled={!name.trim()}
                data-testid="agent-create-btn"
              >
                Create
              </button>
            ) : (
              <button
                className={styles.confirmBtn}
                onClick={() => { if (canImport && activeSessionId) onImport(name.trim(), activeSessionId) }}
                disabled={!canImport}
              >
                Import
              </button>
            )}
          </div>
        </div>

        {previewId && (
          <div className={styles.previewPanel}>
            <div className={styles.previewHeader}>
              <span className={styles.previewTitle}>Preview</span>
              <span className={styles.previewSessionId}>{previewId.slice(0, 8)}</span>
              <button className={styles.previewClose} onClick={() => setPreviewId(null)}>&#10005;</button>
            </div>
            <div className={styles.previewBody}>
              {previewLoading && <span className={styles.loadingText}>Loading...</span>}
              {!previewLoading && previewMessages.length === 0 && (
                <span className={styles.emptyText}>No messages</span>
              )}
              {!previewLoading && previewMessages.map((m, i) => (
                <div key={i} className={`${styles.previewMessage} ${m.role === 'user' ? styles.previewUser : styles.previewAssistant}`}>
                  <span className={styles.previewRole}>{m.role === 'user' ? 'You' : 'Claude'}</span>
                  <span className={styles.previewText}>{m.text}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
