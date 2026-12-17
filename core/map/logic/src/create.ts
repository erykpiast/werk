import type { RootAdded } from './events.ts'

export const MAP_FOLDER = '.werk'
export const LOG_FILE = 'log.jsonl'
export const PIPELINE_LOG_FILE = 'pipeline.jsonl'
/** The board log. The ignore file does not list it, so it stays on this machine with the ticket files and specs (#build-board-local). */
export const BOARD_LOG_FILE = 'board.jsonl'
export const IGNORE_FILE = '.gitignore'

/** The two top cards of a new map, titled after the folder that holds the map. */
export function rootEvents(folder: string, actor: string, at: string): RootAdded[] {
  return [
    { type: 'map:root-added', at, actor, id: 'what', title: `What ${folder} does` },
    { type: 'map:root-added', at, actor, id: 'how', title: `How ${folder} is built` },
  ]
}

/** Ignores every file of the map folder except the log, the pipeline log and this file itself. */
export function ignoreFileText(): string {
  return ['*', `!${IGNORE_FILE}`, `!${LOG_FILE}`, `!${PIPELINE_LOG_FILE}`, ''].join('\n')
}
