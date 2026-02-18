import { useAppStore } from '../../store/app-store'
import styles from './SettingsPanel.module.css'

export function SettingsPanel() {
  const theme = useAppStore((s) => s.theme)
  const setTheme = useAppStore((s) => s.setTheme)
  const fontSize = useAppStore((s) => s.fontSize)
  const setFontSize = useAppStore((s) => s.setFontSize)
  const uiScale = useAppStore((s) => s.uiScale)
  const setUiScale = useAppStore((s) => s.setUiScale)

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
              data-testid="theme-toggle"
            >
              <span className={styles.thumb} />
            </button>
          </div>
          <div className={styles.row}>
            <span className={styles.label}>Terminal font size</span>
            <div className={styles.stepper}>
              <button
                className={styles.stepperButton}
                onClick={() => setFontSize(fontSize - 1)}
                disabled={fontSize <= 8}
              >
                -
              </button>
              <span className={styles.stepperValue} data-testid="font-size-value">{fontSize}</span>
              <button
                className={styles.stepperButton}
                onClick={() => setFontSize(fontSize + 1)}
                disabled={fontSize >= 32}
              >
                +
              </button>
            </div>
          </div>
          <div className={styles.row}>
            <span className={styles.label}>UI font size</span>
            <div className={styles.stepper}>
              <button
                className={styles.stepperButton}
                onClick={() => setUiScale(uiScale - 0.1)}
                disabled={Math.round(uiScale * 10) <= 8}
              >
                -
              </button>
              <span className={styles.stepperValue}>{Math.round(uiScale * 100)}%</span>
              <button
                className={styles.stepperButton}
                onClick={() => setUiScale(uiScale + 0.1)}
                disabled={Math.round(uiScale * 10) >= 14}
              >
                +
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
