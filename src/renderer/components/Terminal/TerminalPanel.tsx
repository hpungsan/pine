import { useEffect, useRef } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { WebglAddon } from '@xterm/addon-webgl'
import '@xterm/xterm/css/xterm.css'
import { useAppStore } from '../../store/app-store'
import styles from './TerminalPanel.module.css'

const darkTermTheme = {
  background: '#1a1a1a',
  foreground: '#e0e0e0',
  cursor: '#e0e0e0',
  selectionBackground: 'rgba(128, 128, 128, 0.3)',
  black: '#1a1a1a',
  red: '#c75c5c',
  green: '#6b9b5a',
  yellow: '#b8a56a',
  blue: '#7a8a9a',
  magenta: '#9a7a9a',
  cyan: '#7a9a9a',
  white: '#c0c0c0',
  brightBlack: '#555555',
  brightRed: '#d47070',
  brightGreen: '#7eb06e',
  brightYellow: '#ccb878',
  brightBlue: '#8e9eae',
  brightMagenta: '#ae8eae',
  brightCyan: '#8eaeae',
  brightWhite: '#e0e0e0',
}

const lightTermTheme = {
  background: '#faf8f3',
  foreground: '#1a1a1a',
  cursor: '#1a1a1a',
  selectionBackground: 'rgba(0, 0, 0, 0.12)',
  black: '#1a1a1a',
  red: '#b84c4c',
  green: '#5a8a4a',
  yellow: '#9a8850',
  blue: '#5a6a7a',
  magenta: '#7a5a7a',
  cyan: '#5a7a7a',
  white: '#e8e6e1',
  brightBlack: '#666666',
  brightRed: '#c95c5c',
  brightGreen: '#6b9b5a',
  brightYellow: '#b09960',
  brightBlue: '#6a7a8a',
  brightMagenta: '#8a6a8a',
  brightCyan: '#6a8a8a',
  brightWhite: '#faf8f3',
}

interface Props {
  ptyId: string
  active: boolean
}

export function TerminalPanel({ ptyId, active }: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const termRef = useRef<Terminal | null>(null)
  const fitRef = useRef<FitAddon | null>(null)
  const theme = useAppStore((s) => s.theme)
  const fontSize = useAppStore((s) => s.fontSize)

  useEffect(() => {
    if (!containerRef.current) return

    const termDiv = containerRef.current
    termDiv.innerHTML = ''

    const { theme: currentTheme, fontSize: currentFontSize } = useAppStore.getState()

    const term = new Terminal({
      fontSize: currentFontSize,
      fontFamily: "'SF Mono', Menlo, 'Cascadia Code', monospace",
      cursorBlink: true,
      cursorStyle: 'bar',
      scrollback: 10000,
      allowProposedApi: true,
      theme: currentTheme === 'light' ? lightTermTheme : darkTermTheme,
    })

    const fitAddon = new FitAddon()
    term.loadAddon(fitAddon)
    term.open(termDiv)

    // Try WebGL, fall back silently
    try {
      term.loadAddon(new WebglAddon())
    } catch {}

    fitRef.current = fitAddon
    termRef.current = term

    // Defer fit until container has real dimensions
    let fitAttempts = 0
    let fitRafId: number
    function tryFit() {
      if (termDiv.clientWidth > 0 && termDiv.clientHeight > 0) {
        fitAddon.fit()
      } else if (++fitAttempts < 30) {
        fitRafId = requestAnimationFrame(tryFit)
      }
    }
    fitRafId = requestAnimationFrame(tryFit)

    // ResizeObserver for reflow
    let resizeTimer: ReturnType<typeof setTimeout>
    const observer = new ResizeObserver(() => {
      clearTimeout(resizeTimer)
      resizeTimer = setTimeout(() => fitAddon.fit(), 100)
    })
    observer.observe(termDiv)

    // Connect to PTY
    term.onData((data) => window.api.pty.write(ptyId, data))
    term.onResize(({ cols, rows }) => window.api.pty.resize(ptyId, cols, rows))
    const unsubData = window.api.pty.onData(ptyId, (data) => term.write(data))

    const focusTimer = setTimeout(() => term.focus(), 50)

    return () => {
      cancelAnimationFrame(fitRafId)
      clearTimeout(focusTimer)
      observer.disconnect()
      clearTimeout(resizeTimer)
      unsubData()
      term.dispose()
      termRef.current = null
      fitRef.current = null
    }
  }, [ptyId])

  // Update terminal theme reactively
  useEffect(() => {
    if (!termRef.current) return
    termRef.current.options.theme = theme === 'light' ? lightTermTheme : darkTermTheme
  }, [theme])

  // Update font size reactively
  useEffect(() => {
    if (!termRef.current) return
    termRef.current.options.fontSize = fontSize
    fitRef.current?.fit()
  }, [fontSize])

  // Focus + refit when becoming active
  useEffect(() => {
    if (!active || !termRef.current) return
    fitRef.current?.fit()
    termRef.current.focus()
  }, [active])

  return (
    <div className={`${styles.terminalContainer} ${active ? styles.active : styles.hidden}`}>
      <div ref={containerRef} className={styles.terminalInner} />
    </div>
  )
}
