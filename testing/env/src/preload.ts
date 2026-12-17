import { FAKE_AGENT_BIN } from '@werk/fake-agent'
import { isCleanRun } from './clean-env.ts'

// Bun's spawn, program lookup and shell read the environment a process started with, so editing
// process.env here would not reach a process that a test starts. The test task starts bun with a
// cleaned environment instead, and this preload refuses a run that did not come through it.
if (!isCleanRun(process.env, FAKE_AGENT_BIN)) {
  throw new Error('This test run did not start from a cleaned environment. Run `make test`, or `bun run test <file>` for one file.')
}
