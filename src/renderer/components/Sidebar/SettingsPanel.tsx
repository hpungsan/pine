import { useAppStore } from '../../store/app-store'
import styles from './SettingsPanel.module.css'

export function SettingsPanel() {
  const theme = useAppStore((s) => s.theme)
  const setTheme = useAppStore((s) => s.setTheme)

  return (
    <div className={styles.settings}>
      <div className={styles.content}>
        <h1 className={styles.title}>Settings</h1>

        <div className={styles.section}>
          <h2 className={styles.sectionTitle}>Appearance</h2>
          <div className={styles.row}>
            <span className={styles.label}>Light mode</span>
            <button
              className={`${styles.toggle} ${theme === 'light' ? styles.on : ''}`}
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
            >
              <span className={styles.thumb} />
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
