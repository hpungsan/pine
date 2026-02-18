import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { useAppStore } from './store/app-store'
import { App } from './App'
import './styles/global.css'

async function main() {
  await useAppStore.getState().hydrateFromDisk()

  // Apply theme + ui-scale to DOM and keep in sync
  document.documentElement.dataset.theme = useAppStore.getState().theme
  document.documentElement.style.setProperty('--ui-scale', String(useAppStore.getState().uiScale))
  useAppStore.subscribe((state) => {
    document.documentElement.dataset.theme = state.theme
    document.documentElement.style.setProperty('--ui-scale', String(state.uiScale))
  })

  // Refresh git info (branch, remote) when window regains focus
  // and poll every 10s while focused (catches branch switches in Pine's bottom shell)
  let gitPoll: ReturnType<typeof setInterval> | null = null
  window.addEventListener('focus', () => {
    useAppStore.getState().refreshProjectGit()
    if (!gitPoll) {
      gitPoll = setInterval(() => useAppStore.getState().refreshProjectGit(), 10_000)
    }
  })
  window.addEventListener('blur', () => {
    if (gitPoll) { clearInterval(gitPoll); gitPoll = null }
  })

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>
  )

  if (window.api?._test?.isTestMode) {
    ;(window as any).__store = useAppStore
  }
}

main()
