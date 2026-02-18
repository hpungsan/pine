import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  outputDir: './test-results',
  timeout: 60_000,
  retries: 0,
  workers: 1, // serial — Electron windows fight for focus
  reporter: [['list'], ['html', { outputFolder: './playwright-report', open: 'never' }]],
  use: { trace: 'retain-on-failure' },
})
