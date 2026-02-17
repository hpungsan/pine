import type { ElectronAPI } from '../preload/index'

declare global {
  interface Window {
    api: ElectronAPI
    __store?: typeof import('./store/app-store').useAppStore
  }
}

export {}
