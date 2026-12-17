// The unit test task. It starts bun test with a cleaned environment (#how-test-env): the fake agent is
// first on the program search list and the home folder is empty, for every process a test starts.
// Every run also leaves one record of its result in the log of runs (#ms-test-runs).
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { unitTestArgs } from './run-config.ts'
import { testRunEnv } from './env.ts'
import { recordRun } from './test-record.ts'

const { env, dispose } = testRunEnv()
const scratch = mkdtempSync(join(tmpdir(), 'werk-test-report-'))
const report = join(scratch, 'junit.xml')
const proc = Bun.spawn([process.execPath, ...unitTestArgs(process.argv.slice(2), process.env), '--reporter=junit', `--reporter-outfile=${report}`], {
  env,
  stdin: 'inherit',
  stdout: 'inherit',
  stderr: 'inherit',
})
const code = await proc.exited
try {
  recordRun(process.cwd(), report, new Date())
} catch {
  // A run that left no report, such as one that did not start, leaves no record.
}
rmSync(scratch, { recursive: true, force: true })
dispose()
process.exit(code)
