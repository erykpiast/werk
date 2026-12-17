// The unit test task. It starts bun test with a cleaned environment (#how-test-env): the fake agent is
// first on the program search list and the home folder is empty, for every process a test starts.
import { unitTestArgs } from './run-config.ts'
import { testRunEnv } from './env.ts'

const { env, dispose } = testRunEnv()
const proc = Bun.spawn([process.execPath, ...unitTestArgs(process.argv.slice(2), process.env)], {
  env,
  stdin: 'inherit',
  stdout: 'inherit',
  stderr: 'inherit',
})
const code = await proc.exited
dispose()
process.exit(code)
