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
  mode: 'agent' | 'shell'
}

export function TerminalPanel({ ptyId, active, mode }: Props) {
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

    // Finder drops + Cmd+V → path text. Agent: bracketed paste, newline-joined
    // (CC's TUI converts to image attachments). Shell: shell-quoted argv, no markers.
    function pathsFromFiles(list: FileList | null | undefined): string[] {
      if (!list) return []
      const out: string[] = []
      for (let i = 0; i < list.length; i++) {
        const f = list.item(i)
        if (!f) continue
        const p = window.api.app.getPathForFile(f)
        if (p) out.push(p)
      }
      return out
    }
    function shellQuote(p: string): string {
      return "'" + p.replace(/'/g, "'\\''") + "'"
    }
    function injectPaths(paths: string[]) {
      if (!paths.length) return
      if (mode === 'agent') {
        window.api.pty.write(ptyId, '\x1b[200~' + paths.join('\n') + '\x1b[201~')
      } else {
        window.api.pty.write(ptyId, paths.map(shellQuote).join(' ') + ' ')
      }
    }
    const onPaste = (e: ClipboardEvent) => {
      const paths = pathsFromFiles(e.clipboardData?.files)
      if (paths.length === 0) return
      e.preventDefault()
      e.stopPropagation()
      injectPaths(paths)
    }
    const onDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) e.preventDefault()
    }
    const onDrop = (e: DragEvent) => {
      const paths = pathsFromFiles(e.dataTransfer?.files)
      if (paths.length === 0) return
      e.preventDefault()
      e.stopPropagation()
      injectPaths(paths)
      term.focus()
    }
    termDiv.addEventListener('paste', onPaste, true)
    termDiv.addEventListener('dragover', onDragOver)
    termDiv.addEventListener('drop', onDrop)

    const focusTimer = setTimeout(() => term.focus(), 50)

    return () => {
      cancelAnimationFrame(fitRafId)
      clearTimeout(focusTimer)
      observer.disconnect()
      clearTimeout(resizeTimer)
      termDiv.removeEventListener('paste', onPaste, true)
      termDiv.removeEventListener('dragover', onDragOver)
      termDiv.removeEventListener('drop', onDrop)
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
