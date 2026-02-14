import { useEffect } from 'react'
import { useAppStore } from '../store/app-store'

export function useShortcuts() {
  useEffect(() => {
    const unsubToggle = window.api.menu.onToggleTerminal(() => {
      useAppStore.getState().toggleBottomPanel()
    })
    const unsubNew = window.api.menu.onNewTerminal(() => {
      useAppStore.getState().addBottomShell()
    })
    return () => { unsubToggle(); unsubNew() }
  }, [])
}
