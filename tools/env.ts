import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FAKE_AGENT_BIN } from '../testing/fake-agent/src/index.ts'
import { cleanEnv } from '../testing/env/src/index.ts'

/** The settings of werk that every test run keeps: the port range that every test server takes its port from. */
const KEPT = ['WERK_PORT_FIRST', 'WERK_PORT_LAST']

/** The cleaned environment of a test run, with a fresh home folder that `dispose` removes. `keep` names more settings that survive the cleaning. */
export function testRunEnv(keep: string[] = []): { env: Record<string, string>; dispose: () => void } {
  const home = mkdtempSync(join(tmpdir(), 'werk-test-home-'))
  const env = cleanEnv(process.env, { home, agentDir: FAKE_AGENT_BIN, keep: [...KEPT, ...keep] })
  env.CI = 'true'
  return { env, dispose: () => rmSync(home, { recursive: true, force: true }) }
}
