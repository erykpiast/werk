import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FAKE_AGENT_BIN } from '../testing/fake-agent/src/index.ts'
import { cleanEnv } from '../testing/env/src/index.ts'

/** The cleaned environment of a test run, with a fresh home folder that `dispose` removes. */
export function testRunEnv(): { env: Record<string, string>; dispose: () => void } {
  const home = mkdtempSync(join(tmpdir(), 'werk-test-home-'))
  const env = cleanEnv(process.env, { home, agentDir: FAKE_AGENT_BIN, keep: ['WERK_PORT_FIRST', 'WERK_PORT_LAST'] })
  env.CI = 'true'
  return { env, dispose: () => rmSync(home, { recursive: true, force: true }) }
}
