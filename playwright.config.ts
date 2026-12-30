import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  workers: 4,
  use: {
    // Test profiles must never reserve a real public storage slot.
    storageState: {cookies:[],origins:[{origin:'http://localhost:4173',localStorage:[{name:'dementia.localOnly',value:'1'}]}]},
    baseURL: 'http://localhost:4173',
    screenshot: 'only-on-failure',
    locale: 'de-DE',
    viewport: { width: 1180, height: 760 },
  },
  webServer: {
    command: 'npm run preview -- --port 4173 --strictPort --bypass-lock' +
      (process.env.DEMENTIA_TEST_DIST ? ' --outDir ' + JSON.stringify(process.env.DEMENTIA_TEST_DIST) : ''),
    url: 'http://localhost:4173',
  },
})
