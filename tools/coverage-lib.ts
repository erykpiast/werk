export const THRESHOLD = 90

export interface LineCount {
  found: number
  hit: number
}

/** The listed pure files: one path per line, a repeat counts once, a line that starts with # is a comment. */
export function parsePureList(text: string): string[] {
  const files = text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('#'))
  return [...new Set(files)].sort()
}

/** A pure file's own test file: the same folder, the same base name, the unit runner's test suffix. */
export function ownTestFor(file: string): string {
  return file.replace(/\.(tsx?)$/, '.test.$1')
}

/** The line counts of each file in an lcov report. */
export function parseLcov(text: string): Map<string, LineCount> {
  const files = new Map<string, LineCount>()
  let current: string | undefined
  let found = 0
  let hit = 0
  for (const line of text.split('\n')) {
    if (line.startsWith('SF:')) {
      current = line.slice(3)
      found = 0
      hit = 0
    } else if (line.startsWith('LF:')) found = Number(line.slice(3))
    else if (line.startsWith('LH:')) hit = Number(line.slice(3))
    else if (line === 'end_of_record' && current !== undefined) {
      files.set(current, { found, hit })
      current = undefined
    }
  }
  return files
}

/** The counts of one listed file in a report. The report may name the file by its path from the root or by an absolute path. */
export function findFile(report: Map<string, LineCount>, file: string): LineCount | undefined {
  for (const [path, counts] of report) if (path === file || path.endsWith(`/${file}`)) return counts
  return undefined
}

export interface FileResult {
  file: string
  /** Null when no line of the file can run, such as a file of type declarations. */
  percent: number | null
  note?: string
}

/** One file's result. A file with no entry in the report counts as 0%, and a file with no executable line passes. */
export function resultFor(file: string, counts: LineCount | undefined, ownTestExists: boolean): FileResult {
  if (!ownTestExists) return { file, percent: 0, note: `no own test file: ${ownTestFor(file)}` }
  if (!counts) return { file, percent: 0, note: 'no entry in the coverage report' }
  if (counts.found === 0) return { file, percent: null }
  return { file, percent: (counts.hit / counts.found) * 100 }
}

export const passes = (result: FileResult, threshold = THRESHOLD) => result.percent === null || result.percent >= threshold

/** One line per listed file, and whether every file passes. */
export function report(results: FileResult[], threshold = THRESHOLD): { lines: string[]; ok: boolean } {
  const lines = results.map((result) => {
    const mark = passes(result, threshold) ? 'PASS' : 'FAIL'
    const shown = result.percent === null ? 'no lines' : `${result.percent.toFixed(1)}%`
    return `${mark}  ${shown.padStart(8)}  ${result.file}${result.note ? `  (${result.note})` : ''}`
  })
  return { lines, ok: results.every((result) => passes(result, threshold)) }
}
