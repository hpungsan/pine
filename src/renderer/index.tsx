import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { useAppStore } from './store/app-store'
import { App } from './App'
import './styles/global.css'

const unsubs: Array<() => void> = []

if ((import.meta as any).hot) {
  ;(import.meta as any).hot.dispose(() => {
    for (const unsub of unsubs) unsub()
    unsubs.length = 0
  })
}

async function main() {
  // Instant branch detection: refresh git info when .git/HEAD changes
  unsubs.push(window.api.pine.onGitHeadChanged(() => {
    useAppStore.getState().refreshProjectGit()
  }))

  // Keep the git HEAD watcher in sync with the active project.
  // Wired before hydration so it fires naturally when hydrateFromDisk() sets state.
  let prevProjectPath: string | null = null
  unsubs.push(useAppStore.subscribe((state) => {
    const path = state.projectIsGit ? state.projectPath : null
    if (path !== prevProjectPath) {
      prevProjectPath = path
      window.api.pine.watchProject(path).catch(() => {})
    }
  }))

  await useAppStore.getState().hydrateFromDisk()

  // Apply theme + ui-scale to DOM and keep in sync
  document.documentElement.dataset.theme = useAppStore.getState().theme
  document.documentElement.style.setProperty('--ui-scale', String(useAppStore.getState().uiScale))
  unsubs.push(useAppStore.subscribe((state) => {
    document.documentElement.dataset.theme = state.theme
    document.documentElement.style.setProperty('--ui-scale', String(state.uiScale))
  }))

  // Refresh git info (branch, remote) when window regains focus
  // and poll every 10s while focused (catches branch switches in Pine's bottom shell)
  let gitPoll: ReturnType<typeof setInterval> | null = null
  const onFocus = () => {
    useAppStore.getState().refreshProjectGit()
    if (!gitPoll) {
      gitPoll = setInterval(() => useAppStore.getState().refreshProjectGit(), 10_000)
    }
  }
  const onBlur = () => {
    if (gitPoll) { clearInterval(gitPoll); gitPoll = null }
  }
  window.addEventListener('focus', onFocus)
  window.addEventListener('blur', onBlur)
  unsubs.push(() => {
    window.removeEventListener('focus', onFocus)
    window.removeEventListener('blur', onBlur)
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
