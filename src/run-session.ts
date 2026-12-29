/**
 * What the run view reads from one session's transcript: its model, its log, its final reply,
 * the tickets it wrote and the verdict it gave. See #ui-board. Pure: run-view-read.ts reads the
 * file.
 */
import { logLineTime, summarizeLogLine } from './board-text.ts'

export type SessionLogLine = { text: string; at?: string }

export type Finding = { severity?: string; ticket?: string; text: string }

export type Transcript = {
  model?: string
  /** The text of the last reply. */
  final?: string
  /** The final reply, when it holds one JSON object. */
  json?: Record<string, unknown>
  log: SessionLogLine[]
  /** How many older lines the log leaves out. */
  cut: number
  /** The tickets whose text the session wrote. */
  wrote: string[]
  findings?: Finding[]
}

/** The overseer's answer to one call: a permission question or a progress check. */
export type OverseerVerdict = {
  check: 'permission' | 'progress'
  verdict: 'allowed' | 'denied' | 'moving' | 'looping' | 'no verdict'
  reason: string
}

/** The parts of a transcript line that are read here. Every value is checked where it is used. */
type Block = {
  type?: string
  id?: string
  name?: string
  is_error?: boolean
  tool_use_id?: string
  input?: { file_path?: unknown; command?: unknown }
}
type Line = { type?: string; result?: unknown; message?: { content?: Block[] } }

const parsed = (line: string): unknown => {
  try {
    return JSON.parse(line)
  } catch {
    return undefined
  }
}

/** The JSON value from the first `open` to the last `close` of a reply, if it parses. */
function jsonIn(text: string, open: '{' | '[', close: '}' | ']'): unknown {
  const from = text.indexOf(open)
  const to = text.lastIndexOf(close)
  return from < 0 || to <= from ? undefined : parsed(text.slice(from, to + 1))
}

const SKIP = /"type":"(rate_limit_event|control_request|control_response|keep_alive|tool_progress)"/

/** The model a transcript says it ran on: the first model id it names. A short word, such as
 *  `inherit` in the definition of a subagent, is used only when no id is there. */
export function modelOf(head: string): string | undefined {
  return (/"model":"(claude-[^"]+)"/.exec(head) ?? /"model":"(?!inherit")([^"<]+)"/.exec(head))?.[1]
}

/** The final reply of a session, from the last `result` line of its transcript. */
export function finalOf(lines: string[]): string | undefined {
  const last = lines.findLast((l) => l.includes('"type":"result"'))
  const e = last === undefined ? undefined : (parsed(last) as Line | undefined)
  return typeof e?.result === 'string' ? e.result : undefined
}

/** The numbers of the ticket files a session wrote and got no error for. A writer changes a
 *  ticket with an edit tool, or with a script in a shell call that names the file. */
function wroteTickets(events: Array<Line | null | undefined>, run: string): string[] {
  const failed = new Set<string>()
  for (const e of events)
    if (e?.type === 'user' && Array.isArray(e.message?.content))
      for (const c of e.message.content) if (c?.type === 'tool_result' && c.is_error && c.tool_use_id) failed.add(c.tool_use_id)
  const file = new RegExp(`/tickets/${run.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/(\\d+)\\.md$`)
  const wrote = new Set<string>()
  for (const e of events) {
    if (e?.type !== 'assistant' || !Array.isArray(e.message?.content)) continue
    for (const c of e.message.content) {
      if (c?.type !== 'tool_use' || failed.has(c.id ?? '')) continue
      if (c.name === 'Write' || c.name === 'Edit' || c.name === 'MultiEdit') {
        const m = file.exec(String(c.input?.file_path ?? ''))
        if (m) wrote.add(m[1]!)
      }
      if (c.name === 'Bash') for (const m of String(c.input?.command ?? '').matchAll(/p\s*=\s*['"](\d+)\.md['"]/g)) wrote.add(m[1]!)
    }
  }
  return [...wrote].sort((a, b) => Number(a) - Number(b)).map((n) => `${run}/${n}`)
}

function findingsOf(final: string): Finding[] | undefined {
  const list = jsonIn(final, '[', ']')
  if (!Array.isArray(list) || !list.every((x) => x && typeof x === 'object')) return undefined
  return (list as Array<Record<string, unknown>>).map((x) => ({
    ...(x.severity ? { severity: String(x.severity) } : {}),
    ...(x.ticket ? { ticket: String(x.ticket) } : {}),
    text: String(x.impact ?? x.finding ?? x.problem ?? x.text ?? JSON.stringify(x).slice(0, 220)),
  }))
}

export function parseTranscript(raw: string, o: { run: string; keep?: number; findings?: boolean }): Transcript {
  const lines = raw.split('\n').filter((l) => l.trim())
  const events = lines.map((l) => parsed(l) as Line | undefined)
  const log: SessionLogLine[] = []
  for (const line of lines) {
    if (SKIP.test(line)) continue
    const text = summarizeLogLine(line)
    if (!text) continue
    const at = logLineTime(line)
    log.push(at ? { text, at } : { text })
  }
  const keep = o.keep ?? 200
  const final = finalOf(lines)
  const json = final === undefined ? undefined : jsonIn(final, '{', '}')
  const findings = o.findings && final !== undefined ? findingsOf(final) : undefined
  const model = modelOf(raw.slice(0, 100_000))
  return {
    ...(model ? { model } : {}),
    ...(final === undefined ? {} : { final }),
    ...(json && typeof json === 'object' && !Array.isArray(json) ? { json: json as Record<string, unknown> } : {}),
    log: log.slice(-keep),
    cut: Math.max(0, log.length - keep),
    wrote: wroteTickets(events, o.run),
    ...(findings ? { findings } : {}),
  }
}

export function overseerVerdict(file: string, final: string | undefined): OverseerVerdict {
  const v = ((final === undefined ? undefined : jsonIn(final, '{', '}')) ?? {}) as Record<string, unknown>
  return {
    check: /(^|\/)ask-/.test(file) ? 'permission' : 'progress',
    verdict: 'allow' in v ? (v.allow ? 'allowed' : 'denied') : 'looping' in v ? (v.looping ? 'looping' : 'moving') : 'no verdict',
    reason: String(v.comment ?? v.reason ?? ''),
  }
}
