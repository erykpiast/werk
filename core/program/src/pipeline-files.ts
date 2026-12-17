import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ignoreFileText, PIPELINE_LOG_FILE } from '@werk/map'
import { CHECK_FOLDER, missingIgnoreRules, TRANSCRIPT_FOLDER } from '@werk/pipeline'
import type { MapPaths } from './mapfolder.ts'

/**
 * Adds the ignore rules of the detail files to the map folder's ignore file when it lacks them, so the files stay untracked and the
 * pipeline log stays tracked. A file that is missing is made first. The first write of the pipeline log calls this, in any project (#ms-store-detail).
 */
export function ensureIgnoreRules(paths: MapPaths): void {
  const current = existsSync(paths.ignore) ? readFileSync(paths.ignore, 'utf8') : ignoreFileText()
  const missing = missingIgnoreRules(current, PIPELINE_LOG_FILE)
  if (missing.length === 0 && existsSync(paths.ignore)) return
  mkdirSync(paths.folder, { recursive: true })
  const lead = current === '' || current.endsWith('\n') ? current : `${current}\n`
  writeFileSync(paths.ignore, `${lead}${missing.map((rule) => `${rule}\n`).join('')}`)
}

export type DetailKind = 'transcript' | 'check'

/** Where the detail file of a step sits, from the map folder. */
export const detailPath = (kind: DetailKind, name: string) => join(kind === 'transcript' ? TRANSCRIPT_FOLDER : CHECK_FOLDER, `${name}.txt`)

/** Writes the full transcript of a session or the full output of a check to its own file. Returns the path from the map folder, which the ended event names. */
export function writeDetail(paths: MapPaths, kind: DetailKind, name: string, text: string): string {
  const folder = kind === 'transcript' ? paths.transcripts : paths.checks
  mkdirSync(folder, { recursive: true })
  const relative = detailPath(kind, name)
  writeFileSync(join(paths.folder, relative), text)
  return relative
}
