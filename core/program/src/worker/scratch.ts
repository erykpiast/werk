import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PROJECT_SETTINGS } from '@werk/build'
import { launcherScript, runsFromSource } from '../launcher.ts'
import { isAlive, readLock } from '../lock.ts'
import { createMap, mapPaths } from '../mapfolder.ts'

export interface Scratch {
  /** The folder of the scratch map. */
  root: string
  /** The folder with the launcher named werk that works on the scratch map. It goes first on the builder's program search list. */
  bin: string
  /** Stops the core that a scratch call started, and removes the scratch map. */
  dispose(): void
}

/** The settings of a project, for a map: the log and the board. */
export function projectSettings(root: string): Record<string, string> {
  const paths = mapPaths(root)
  const values: Record<string, string> = { WERK_LOG: paths.log, WERK_BOARD: paths.board }
  for (const name of PROJECT_SETTINGS) if (values[name] === undefined) throw new Error(`no value for ${name}`)
  return values
}

/**
 * An empty map of its own for the scratch runs of one builder, with a launcher named werk that works on it (#pipe-agent-scratch-write).
 * A call through the launcher adds, links and decides cards there, so the real map never sees them. `dispose` removes the map when the build ends.
 */
export async function createScratch(): Promise<Scratch> {
  const root = mkdtempSync(join(tmpdir(), 'werk-scratch-'))
  await createMap(root, 'scratch')
  const bin = join(root, 'bin')
  mkdirSync(bin)
  const file = join(bin, 'werk')
  const entry = runsFromSource(process.execPath) ? join(import.meta.dir, '..', 'cli.ts') : undefined
  writeFileSync(file, launcherScript(process.execPath, entry, projectSettings(root)))
  chmodSync(file, 0o755)
  return {
    root,
    bin,
    dispose() {
      // A scratch call starts a core of its own for the scratch map. It stops with the map.
      const lock = readLock(root)
      if (lock && lock.pid !== process.pid && isAlive(lock.pid)) {
        try {
          process.kill(lock.pid, 'SIGTERM')
        } catch {
          // The core ended between the check and the signal.
        }
      }
      rmSync(root, { recursive: true, force: true })
    },
  }
}
