import { useState, useRef, useEffect, useCallback } from 'react'
import { createPortal } from 'react-dom'
import type { Agent } from '../../store/types'
import styles from './AgentMenu.module.css'

interface AgentMenuProps {
  agent: Agent
  triggerClassName: string
  onRename: () => void
  onStop: () => void
  onRemove: () => void
  onCopySessionId: () => void
}

export function AgentMenu({ agent, triggerClassName, onRename, onStop, onRemove, onCopySessionId }: AgentMenuProps) {
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ top: 0, left: 0, above: false })

  const close = useCallback(() => setOpen(false), [])

  // Close on outside click (capture phase) and Escape
  useEffect(() => {
    if (!open) return
    const handleMouseDown = (e: MouseEvent) => {
      if (menuRef.current?.contains(e.target as Node)) return
      if (triggerRef.current?.contains(e.target as Node)) return
      close()
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    document.addEventListener('mousedown', handleMouseDown, true)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleMouseDown, true)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open, close])

  // Focus first item on open
  useEffect(() => {
    if (!open || !menuRef.current) return
    const items = menuRef.current.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')
    if (items.length > 0) items[0].focus()
  }, [open])

  const handleKeyNav = useCallback((e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const items = menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')
    if (!items?.length) return
    const idx = Array.from(items).indexOf(document.activeElement as HTMLButtonElement)
    if (e.key === 'ArrowDown') items[(idx + 1) % items.length].focus()
    else items[(idx - 1 + items.length) % items.length].focus()
  }, [])

  // Position menu relative to trigger using viewport coords
  const handleOpen = useCallback((e: React.MouseEvent) => {
    e.stopPropagation()
    if (open) { close(); return }
    if (!triggerRef.current) return
    const rect = triggerRef.current.getBoundingClientRect()
    const above = window.innerHeight - rect.bottom < 120
    setPos({
      top: above ? rect.top : rect.bottom + 2,
      left: rect.right,
      above,
    })
    setOpen(true)
  }, [open, close])

  return (
    <>
      <button
        ref={triggerRef}
        className={triggerClassName}
        aria-expanded={open}
        onClick={handleOpen}
        title="Agent actions"
      >
        &#8942;
      </button>
      {open && createPortal(
        <div
          ref={menuRef}
          className={styles.menu}
          style={{
            position: 'fixed',
            ...(pos.above
              ? { bottom: window.innerHeight - pos.top + 2, right: window.innerWidth - pos.left }
              : { top: pos.top, right: window.innerWidth - pos.left }),
          }}
          role="menu"
          onKeyDown={handleKeyNav}
        >
          <button
            className={styles.menuItem}
            role="menuitem"
            onClick={(e) => { e.stopPropagation(); close(); onRename() }}
          >
            Rename
          </button>
          {agent.status === 'alive' && (
            <button
              className={`${styles.menuItem} ${styles.menuItemDanger}`}
              role="menuitem"
              onClick={(e) => { e.stopPropagation(); close(); onStop() }}
            >
              Stop Agent
            </button>
          )}
          <button
            className={styles.menuItem}
            role="menuitem"
            onClick={(e) => { e.stopPropagation(); close(); onRemove() }}
          >
            Remove
          </button>
          <button
            className={styles.menuItem}
            role="menuitem"
            onClick={(e) => { e.stopPropagation(); close(); onCopySessionId() }}
          >
            Copy Session ID
          </button>
        </div>,
        document.body,
      )}
    </>
  )
}
