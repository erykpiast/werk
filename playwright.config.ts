import { defineConfig, devices } from '@playwright/test'
import { testPort } from './src/test/test-ports.ts'

const PORT = process.env.WERK_E2E_PORT ?? String(testPort(0))

/**
 * The browser half of #how-test-runner. Specs assert DOM and accessibility structure;
 * every spec also writes a PNG to e2e/evidence/, which nothing compares — see
 * #how-test-browser. Read a PNG through a subagent, not in the main conversation.
 */
export default defineConfig({
  testDir: 'e2e',
  // #how-test-e2e-name: the unit runner loads .test and .spec files, so these have a suffix of their own.
  testMatch: '**/*.e2e.ts',
  outputDir: 'test-results',
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
    // Never a visible window: it would take focus from the person at the keyboard.
    headless: true,
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1400, height: 900 } } }],
  webServer: {
    command: 'bun e2e/serve-fixture.ts',
    url: `http://localhost:${PORT}/api/graph`,
    reuseExistingServer: false,
    timeout: 30_000,
    stdout: 'pipe',
  },
})
