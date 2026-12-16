import { defineConfig } from '@playwright/test'
const baseURL = 'http://127.0.0.1:4411'
const viewport = { width: 1440, height: 1080 }
export default defineConfig({
  testDir: 'tests',
  testMatch: '**/*.spec.ts',
  workers: 1,
  timeout: 60000,
  use: {
    baseURL,
    viewport,
    channel: process.env.CHANNEL,
    video: process.env.RECORD ? { mode: 'on', size: viewport } : 'off',
  },
  webServer: {
    url: baseURL,
    command: 'PAUSED=1 PORT=4411 npm start',
    timeout: 90000,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 },
  },
})
