import { join } from 'node:path'
import { createLocalRunner } from '@werk/runner-local'
import { call, WireError } from './wire-client.ts'
import { isAlive, readLock } from './lock.ts'
import { ProjectSettingsError, resolveMapRoot } from './mapfolder.ts'
import { CliError } from './registry.ts'

export interface Connection {
  root: string
  baseUrl: string
}

const CLI_PATH = join(import.meta.dir, 'cli.ts')
const START_TIMEOUT_MS = 15000
/** A core that the command line starts stops by itself after this long with no request. */
export const AUTO_CORE_IDLE_MS = 5 * 60 * 1000

async function liveCore(root: string): Promise<string | undefined> {
  const lock = readLock(root)
  if (!lock || lock.port === null || !isAlive(lock.pid)) return undefined
  const baseUrl = `http://127.0.0.1:${lock.port}`
  try {
    await call(baseUrl, 'core.info', {})
    return baseUrl
  } catch (error) {
    if (error instanceof WireError) return undefined
    throw error
  }
}

/**
 * Finds the core of the map at or above a folder, and starts a local one when none runs.
 * Every verb but serve goes through here, so none of them creates a map.
 */
export async function connectCore(cwd: string, env: Record<string, string | undefined>): Promise<Connection> {
  let root: string | undefined
  try {
    root = resolveMapRoot(cwd, env)
  } catch (error) {
    if (error instanceof ProjectSettingsError) throw new CliError(error.message)
    throw error
  }
  if (!root) throw new CliError(`no map at or above ${cwd}. Run \`werk serve\` in the project folder to create one.`)

  const running = await liveCore(root)
  if (running) return { root, baseUrl: running }

  const childEnv = Object.fromEntries(Object.entries(env).filter((entry): entry is [string, string] => entry[1] !== undefined))
  await createLocalRunner().start({
    cmd: [process.execPath, CLI_PATH, 'serve', '--quiet', `--idle-exit-ms=${AUTO_CORE_IDLE_MS}`],
    cwd: root,
    env: childEnv,
    background: true,
  })

  const deadline = Date.now() + START_TIMEOUT_MS
  while (Date.now() < deadline) {
    const baseUrl = await liveCore(root)
    if (baseUrl) return { root, baseUrl }
    await Bun.sleep(25)
  }
  throw new CliError('the local core did not start in time')
}
