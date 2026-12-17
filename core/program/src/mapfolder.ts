import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { BOARD_LOG_FILE, IGNORE_FILE, ignoreFileText, LOG_FILE, MAP_FOLDER, PIPELINE_LOG_FILE, rootEvents } from '@werk/map'
import { CHECK_FOLDER, PATCH_FOLDER, TRANSCRIPT_FOLDER } from '@werk/pipeline'
import { createFileStore } from '@werk/store-file'

export interface MapPaths {
  folder: string
  log: string
  pipelineLog: string
  board: string
  /** The detail files of the pipeline log: one transcript for each agent session, one output for each check run (#ms-store-detail). */
  transcripts: string
  checks: string
  /** The patches of the stamps, beside the board (#pipe-stamp). */
  patches: string
  /** The folder of the chat logs and stored sessions. The map's ignore file keeps it out of version control. */
  chat: string
  /** What each conversation may do with no question, chosen with Always allow. */
  allow: string
  /** One line for each question that the person answered. */
  askLog: string
  ignore: string
  lock: string
}

export function mapPaths(root: string): MapPaths {
  const folder = join(root, MAP_FOLDER)
  return {
    folder,
    log: join(folder, LOG_FILE),
    pipelineLog: join(folder, PIPELINE_LOG_FILE),
    board: join(folder, BOARD_LOG_FILE),
    transcripts: join(folder, TRANSCRIPT_FOLDER),
    checks: join(folder, CHECK_FOLDER),
    patches: join(folder, PATCH_FOLDER),
    chat: join(folder, 'chat'),
    allow: join(folder, 'allow.json'),
    askLog: join(folder, 'ask-log.jsonl'),
    ignore: join(folder, IGNORE_FILE),
    lock: join(folder, 'core.json'),
  }
}

/** The folder that holds the map: the given folder or the nearest one above it with a .werk folder that holds a log. */
export function findMapRoot(from: string): string | undefined {
  for (let dir = resolve(from); ; dir = dirname(dir)) {
    if (existsSync(mapPaths(dir).log)) return dir
    if (dirname(dir) === dir) return undefined
  }
}

/** Creates a map in a folder: the ignore file first, then the log with the two decided top cards. */
export async function createMap(dir: string, actor = 'person', now = new Date()): Promise<void> {
  const root = resolve(dir)
  const paths = mapPaths(root)
  mkdirSync(paths.folder, { recursive: true })
  writeFileSync(paths.ignore, ignoreFileText())
  // The log goes last: a map exists only once its log does, so an interrupted creation can run again.
  await createFileStore(paths.log).append(rootEvents(basename(root) || 'project', actor, now.toISOString()))
}

/** Where a subtree's ticket folder and spec sit, both under the subtree id in the map folder. The map's ignore file keeps them local (#build-board-local). */
export function planPaths(root: string, subtree: string) {
  const folder = join(mapPaths(root).folder, 'plan', subtree)
  return { folder, tickets: join(folder, 'tickets'), spec: join(folder, 'spec.md') }
}
