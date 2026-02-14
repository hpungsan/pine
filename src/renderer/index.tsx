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

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>
  )
}

main()
