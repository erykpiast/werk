/**
 * The proof-of-work report of a pass, on disk: an empty folder for each pass inside the build's
 * run folder, and the reads the board makes of it (#build-report, #build-report-local).
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { extname, isAbsolute, join, relative } from 'node:path'
import { REPORT_FILE } from './build-prompt.ts'
import type { PipelineEvent } from './pipeline.ts'
import { projectRoot } from './project.ts'
import { readTicketEvents } from './ticket-pipeline-read.ts'

/** An empty report folder for one pass, inside the build's own run folder. */
export function freshReportDir(runDir: string, pass: number): string {
  const dir = join(runDir, `report-${pass}`)
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  return dir
}

/** The report folders the ticket's pass records name, oldest first. */
export function reportDirs(events: PipelineEvent[]): string[] {
  const out: string[] = []
  for (const e of events) {
    const r = (e.payload as { pass_end?: { report?: unknown } }).pass_end?.report
    if (typeof r === 'string' && !out.includes(r)) out.push(r)
  }
  return out
}

/** The types an artifact is served as. An agent writes these files, so no type that runs a
 *  script in the page, such as SVG or HTML, is on the list. */
const TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
}

export const contentType = (file: string): string => TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream'

const fail = (status: number, message: string) => Object.assign(new Error(message), { status })

/** A report folder of the ticket, as an absolute path. `dir` must be one its pass records name
 *  and lie under the project, so the routes never read an arbitrary path. */
function ownDir(id: string, dir: string, o: { path?: string; cwd?: string }): string {
  if (!reportDirs(readTicketEvents(id, o.path)).includes(dir)) throw fail(404, `no pass of ${id} wrote a report in ${JSON.stringify(dir)}`)
  const cwd = o.cwd ?? projectRoot()
  const abs = isAbsolute(dir) ? dir : join(cwd, dir)
  const rel = relative(cwd, abs)
  if (rel.startsWith('..') || isAbsolute(rel)) throw fail(400, 'the report folder is outside the project')
  return abs
}

/** The report's text and the other files in its folder. `text` is null when the folder is gone. */
export function readReport(
  id: string,
  dir: string,
  o: { path?: string; cwd?: string } = {},
): { dir: string; text: string | null; files: string[] } {
  const abs = ownDir(id, dir, o)
  const file = join(abs, REPORT_FILE)
  if (!existsSync(file)) return { dir, text: null, files: [] }
  const files = readdirSync(abs)
    .filter((f) => f !== REPORT_FILE && statSync(join(abs, f)).isFile())
    .sort()
  return { dir, text: readFileSync(file, 'utf8'), files }
}

/** One artifact of a report: a file directly in the folder, by its name. */
export function reportFile(
  id: string,
  dir: string,
  name: string,
  o: { path?: string; cwd?: string } = {},
): { bytes: Buffer; type: string } {
  if (!name || name.includes('/') || name.includes('\\') || name.startsWith('.'))
    throw fail(400, `not a file of the report: ${JSON.stringify(name)}`)
  const abs = join(ownDir(id, dir, o), name)
  if (!existsSync(abs) || !statSync(abs).isFile()) throw fail(404, `the report has no file ${JSON.stringify(name)}`)
  return { bytes: readFileSync(abs), type: contentType(name) }
}
