import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  workers: 4,
  use: {
    baseURL: 'http://localhost:4173',
    screenshot: 'only-on-failure',
    locale: 'de-DE',
    viewport: { width: 1180, height: 760 },
  },
  webServer: {
    command: 'npm run preview -- --port 4173 --strictPort --bypass-lock',
    url: 'http://localhost:4173',
  },
})
