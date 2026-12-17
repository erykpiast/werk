import { CHECK_FOLDER, PATCH_FOLDER, TRANSCRIPT_FOLDER } from './events.ts'

/** The rules that keep the detail files and the patches out of version control. */
export const DETAIL_RULES = [`/${TRANSCRIPT_FOLDER}/`, `/${CHECK_FOLDER}/`, `/${PATCH_FOLDER}/`]

/**
 * The lines to add to the map folder's ignore file so the detail files stay untracked and the pipeline log stays tracked (#ms-store-detail).
 * A line the file holds already is not added again. The log is kept with a `!` line only when the file ignores everything.
 */
export function missingIgnoreRules(current: string, logFile: string): string[] {
  const held = new Set(current.split('\n').map((line) => line.trim()))
  const wanted = [...DETAIL_RULES]
  if (held.has('*')) wanted.push(`!${logFile}`)
  return wanted.filter((rule) => !held.has(rule))
}
