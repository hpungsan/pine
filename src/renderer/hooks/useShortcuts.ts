import { useEffect } from 'react'
import { useAppStore } from '../store/app-store'

export function useShortcuts() {
  useEffect(() => {
    const unsubs = [
      window.api.menu.onToggleTerminal(() => useAppStore.getState().toggleBottomPanel()),
      window.api.menu.onNewTerminal(() => useAppStore.getState().addBottomShell()),
      window.api.menu.onZoomIn(() => useAppStore.getState().zoomIn()),
      window.api.menu.onZoomOut(() => useAppStore.getState().zoomOut()),
      window.api.menu.onZoomReset(() => useAppStore.getState().zoomReset()),
    ]
    return () => unsubs.forEach((u) => u())
  }, [])
}
