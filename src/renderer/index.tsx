import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { useAppStore } from './store/app-store'
import { App } from './App'
import './styles/global.css'

async function main() {
  await useAppStore.getState().hydrateFromDisk()

  // Apply theme to DOM and keep in sync
  document.documentElement.dataset.theme = useAppStore.getState().theme
  useAppStore.subscribe((state) => {
    document.documentElement.dataset.theme = state.theme
  })

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>
  )
}

main()
