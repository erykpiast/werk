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
  /** The images that the person pasted into the composer, with an ignore file of their own (#chat-images). */
  attachments: string
  /** What each conversation may do with no question, chosen with Always allow. */
  allow: string
  /** One line for each question that the person answered. */
  askLog: string
  /** The live record of the reviewer that the latest accept of an amend started (#map-review-live). */
  reviewLive: string
  /** What the reviewer's process wrote, and the message it started from (#map-review-start). */
  reviewLog: string
  reviewInput: string
  /** The connection status that the server's probe writes and every build process reads (#build-offline-status). */
  connection: string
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
    attachments: join(folder, 'attachments'),
    allow: join(folder, 'allow.json'),
    askLog: join(folder, 'ask-log.jsonl'),
    reviewLive: join(folder, 'review-live.json'),
    reviewLog: join(folder, 'review.log'),
    reviewInput: join(folder, 'review-input.jsonl'),
    connection: join(folder, 'connection.json'),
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

export class ProjectSettingsError extends Error {}

/**
 * The folder of the map that a call works on. The project's settings name it when they are set, all together (#pipe-agent-board-env);
 * otherwise it is the nearest map at or above the folder. Returns undefined when neither names a map.
 */
export function resolveMapRoot(cwd: string, env: Record<string, string | undefined>): string | undefined {
  const log = env.WERK_LOG?.trim()
  const board = env.WERK_BOARD?.trim()
  if (!log && !board) return findMapRoot(cwd)
  if (!log || !board) throw new ProjectSettingsError('the project settings WERK_LOG and WERK_BOARD are given together: one of them is missing')
  const root = dirname(dirname(resolve(log)))
  const paths = mapPaths(root)
  if (paths.log !== resolve(log) || paths.board !== resolve(board) || !existsSync(paths.log))
    throw new ProjectSettingsError(`WERK_LOG and WERK_BOARD do not name the log and the board of one map: ${log} and ${board}`)
  return root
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
