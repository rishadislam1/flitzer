import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  outputDir: './test-results',
  timeout: 30_000,
  workers: 1,
  // On GitHub, failures also become annotations, readable without opening the job log.
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
})
