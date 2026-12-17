// The browser test task (#how-test-browser). It starts Playwright's runner with the cleaned environment of a test run:
// the fake agent is first on the program search list and the home folder is empty, for every process a test starts.
import { homedir } from 'node:os'
import { join } from 'node:path'
import { testRunEnv } from './env.ts'

/** Where Playwright keeps its browsers. The empty home folder of the run would hide them, so the real place goes in the environment. */
const browsers =
  process.env.PLAYWRIGHT_BROWSERS_PATH ?? join(homedir(), process.platform === 'darwin' ? 'Library/Caches/ms-playwright' : '.cache/ms-playwright')

// The screenshot folder is a setting of werk's own, so the cleaning keeps it when the caller named one (#pipe-visual-shots).
const { env, dispose } = testRunEnv(['WERK_SHOTS_DIR'])
env.PLAYWRIGHT_BROWSERS_PATH = browsers
const proc = Bun.spawn([join(import.meta.dir, '..', 'node_modules', '.bin', 'playwright'), 'test', ...process.argv.slice(2)], {
  cwd: join(import.meta.dir, '..'),
  env,
  stdin: 'inherit',
  stdout: 'inherit',
  stderr: 'inherit',
})
const code = await proc.exited
dispose()
process.exit(code)
