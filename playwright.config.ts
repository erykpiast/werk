import { defineConfig } from '@playwright/test'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { BINDER_FOLDER, browserTestMatch } from './tools/run-config.ts'

const here = import.meta.dirname

export default defineConfig({
  testDir: here,
  // Only the browser suffix: the unit runner loads .test and .spec files, and neither of them runs here (#how-test-e2e-name).
  testMatch: browserTestMatch(existsSync(join(here, BINDER_FOLDER))),
  testIgnore: ['**/node_modules/**'],
  outputDir: join(here, 'test-results'),
  workers: 2,
  reporter: 'list',
  use: { browserName: 'chromium', viewport: { width: 1280, height: 800 } },
})
