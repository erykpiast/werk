/**
 * The files behind a ticket's pipeline view: the pipeline log's events of one ticket, and the
 * output file of one step beside the log (#ms-store-detail). The I/O half of ticket-pipeline.ts.
 */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { isAbsolute, join, relative } from 'node:path'
import type { PipelineEvent } from './pipeline.ts'
import { paths, projectRoot } from './project.ts'

/** The events of one ticket, in log order. A line that holds no ticket id is not parsed, so a
 *  log of tens of thousands of lines costs one scan. A line that is not JSON is skipped: the
 *  view must not fail on one bad line. */
export function readTicketEvents(id: string, path = paths.pipeline): PipelineEvent[] {
  if (!existsSync(path)) return []
  const needle = `"ticket":${JSON.stringify(id)}`
  const out: PipelineEvent[] = []
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    if (!line.includes(needle)) continue
    try {
      out.push(JSON.parse(line) as PipelineEvent)
    } catch {
      // A half-written last line waits for the next read.
    }
  }
  return out
}

/** The most of a step's output the view holds: the end, where a failure is. */
export const OUTPUT_TAIL = 12_000

/** The file names of this ticket's steps: the only files the output route may read. */
export function stepFiles(events: PipelineEvent[]): Set<string> {
  const out = new Set<string>()
  for (const e of events) {
    const f = (e.payload as { file?: unknown }).file
    if (typeof f === 'string') out.add(f)
  }
  return out
}

/**
 * The output of one step of a ticket. `file` must be one the ticket's own events name, and must
 * lie under the project, so the route never reads an arbitrary path. `text` is null when the
 * file is gone; `cut` is the number of characters left off the start.
 */
export function readStepOutput(id: string, file: string, opts: { path?: string; cwd?: string } = {}): { text: string | null; cut: number } {
  const events = readTicketEvents(id, opts.path)
  if (!stepFiles(events).has(file))
    throw Object.assign(new Error(`no step of ${id} names the file ${JSON.stringify(file)}`), { status: 404 })
  const cwd = opts.cwd ?? projectRoot()
  const abs = isAbsolute(file) ? file : join(cwd, file)
  const rel = relative(cwd, abs)
  if (rel.startsWith('..') || isAbsolute(rel)) throw Object.assign(new Error('the file is outside the project'), { status: 400 })
  if (!existsSync(abs) || !statSync(abs).isFile()) return { text: null, cut: 0 }
  const text = readFileSync(abs, 'utf8')
  return text.length > OUTPUT_TAIL ? { text: text.slice(-OUTPUT_TAIL), cut: text.length - OUTPUT_TAIL } : { text, cut: 0 }
}
