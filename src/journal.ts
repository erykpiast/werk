/**
 * The journal (#prin-log): one append-only file of everything werk does, in time order.
 *
 * `.werk/journal/` holds it. The folder ignores itself, so nothing in it can be committed
 * (#map-local-ignore).
 *
 *   journal.jsonl        one short line per operation, transition, process and error
 *   chats/<name>.jsonl   the full stream of one chat agent: messages, tool calls, results
 *   detail/<day>/...     a value too long for a line, such as a prompt or a stderr
 *   sessions/<id>/       the subagent transcripts of a pipeline session
 *
 * Writing never throws and never waits. A failed write is said on stderr, counted, and
 * recorded as a gap in the journal by the next write that works. The journal is a record
 * for a person: no program computes state from it.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { redact, redactedJson } from './journal-redact.ts'
import { paths } from './project.ts'

/** The longest value a journal line holds itself. A longer one goes to a detail file. */
const INLINE_CHARS = 2000

type Fields = Record<string, unknown>
export type JournalOptions = {
  /** The `.werk` folder to write under. Default: the current project's. */
  werk?: string
}

// ---------- failures ----------

const lost = { total: 0, pending: 0, since: '', error: '' }

/** A write failed. It is said once for each gap, not once for each line. */
function failed(err: unknown, what: string): void {
  try {
    const message = err instanceof Error ? err.message : String(err)
    lost.total++
    lost.error = `${what}: ${message}`
    if (lost.pending++ === 0) {
      lost.since = new Date().toISOString()
      // Not console.error: the command line records console.error in the journal.
      process.stderr.write(`werk: the journal could not be written (${lost.error}). Work goes on; lines are lost.\n`)
    }
  } catch {
    // Nothing is left to report to.
  }
}

/** How many writes failed in this process, and the last reason. */
export const journalHealth = () => ({ lost: lost.total, error: lost.error })

// ---------- where ----------

/** The journal folder of a project, made with its ignore file first. Undefined where there
 *  is no `.werk`: the journal never creates a map folder. */
function folder(werk: string): string | undefined {
  if (!existsSync(werk)) return undefined
  const dir = join(werk, 'journal')
  const ignore = join(dir, '.gitignore')
  if (!existsSync(ignore)) {
    mkdirSync(dir, { recursive: true })
    // Before any content: a folder that cannot say "ignore me" gets nothing written.
    writeFileSync(ignore, '*\n')
  }
  return dir
}

/** The `.werk` folder a file sits in, so a transcript finds the journal of its own project. */
export function werkOf(path: string): string | undefined {
  for (let dir = dirname(path); dir !== dirname(dir); dir = dirname(dir)) if (dir.endsWith('/.werk')) return dir
  return undefined
}

// ---------- tags ----------

const processTags: Fields = {}
const scopedTags = new AsyncLocalStorage<Fields>()

/** Name what this process works on, such as its run. Every later line carries it. */
export const tagProcess = (fields: Fields) => Object.assign(processTags, fields)

/** Every line written inside `fn`, now and later, carries these fields. */
export const withTags = <T>(fields: Fields, fn: () => T): T => scopedTags.run({ ...scopedTags.getStore(), ...fields }, fn)

function tags(): Fields {
  const out: Fields = {}
  if (process.env.WERK_ROLE) out.role = process.env.WERK_ROLE
  if (process.env.WERK_CONVO) out.convo = process.env.WERK_CONVO
  return { ...out, ...processTags, ...scopedTags.getStore() }
}

// ---------- detail files ----------

let serial = 0

/** A new detail file's path inside the journal folder. No two processes make the same one. */
function detailName(label: string, ext: string): string {
  const now = new Date().toISOString()
  const clean = label.replace(/[^A-Za-z0-9_.-]+/g, '-').slice(0, 60)
  return join('detail', now.slice(0, 10), `${now.slice(11, 23).replace(/[:.]/g, '')}-${process.pid}-${++serial}-${clean}.${ext}`)
}

function appendTo(dir: string, file: string, text: string): void {
  const path = join(dir, file)
  try {
    appendFileSync(path, text)
  } catch {
    mkdirSync(dirname(path), { recursive: true })
    appendFileSync(path, text)
  }
}

/** A long value: written to a detail file, and named on the line in its place. */
function shrink(dir: string, label: string, value: unknown): unknown {
  if (value === undefined || value === null || typeof value === 'number' || typeof value === 'boolean') return value
  if (typeof value === 'string' && value.length <= INLINE_CHARS) return value
  const json = redactedJson(value)
  if (json.length <= INLINE_CHARS) return JSON.parse(json)
  const text = typeof value === 'string' ? redact(value) : json
  const file = detailName(label, typeof value === 'string' ? 'txt' : 'json')
  appendTo(dir, file, text)
  return { file, chars: text.length, head: text.slice(0, 200) }
}

// ---------- writes ----------

/**
 * Append one line to the journal. `kind` says what happened, such as `command.started`. A
 * field too long for a line goes to a detail file.
 */
export function journal(kind: string, fields: Fields = {}, o: JournalOptions = {}): void {
  try {
    const dir = folder(o.werk ?? paths.werk)
    if (!dir) return
    const line: Fields = { at: new Date().toISOString(), kind, pid: process.pid }
    for (const [key, value] of Object.entries({ ...tags(), ...fields })) {
      if (value !== undefined) line[key] = shrink(dir, `${kind}-${key}`, value)
    }
    appendTo(dir, 'journal.jsonl', redactedJson(line) + '\n')
    if (lost.pending) {
      const gap = { at: new Date().toISOString(), kind: 'journal.lost', pid: process.pid, count: lost.pending, since: lost.since }
      appendTo(dir, 'journal.jsonl', redactedJson({ ...gap, error: lost.error }) + '\n')
      lost.pending = 0
    }
  } catch (err) {
    failed(err, kind)
  }
}

/** The fields of another log's event that say what it is about. The words of a card, the
 *  review findings and the rest stay in that log. */
const ABOUT = [
  'id',
  'node',
  'from',
  'to',
  'status',
  'type',
  'run',
  'ticket',
  'build',
  'stage',
  'step',
  'plan',
  'pass',
  'name',
  'column',
  'gate',
  'result',
  'green',
  'end',
  'code',
  'file',
  'ms',
  'costUsd',
  'reason',
  'detail',
  'error',
  'pid',
]

/**
 * A line for one event of the map log, the board log, the pipeline log or the request queue.
 * It points at the event by its log and number, and copies no more than says what it is
 * about (#ms-store-no-moves).
 */
export function journalEvent(
  log: 'map' | 'board' | 'pipeline' | 'map-requests',
  event: { seq?: number; type?: string; actor?: string; payload?: unknown },
  o: JournalOptions = {},
): void {
  try {
    const payload = (event.payload ?? {}) as Fields
    const about = Object.fromEntries(ABOUT.filter((k) => payload[k] !== undefined).map((k) => [k, payload[k]]))
    journal('event', { log, seq: event.seq, event: event.type, actor: event.actor, about }, o)
  } catch (err) {
    failed(err, `event of the ${log} log`)
  }
}

/** Append one record to a transcript in the journal folder, such as `chats/main.jsonl`. */
export function transcribe(file: string, record: Fields, o: JournalOptions = {}): void {
  try {
    const dir = folder(o.werk ?? paths.werk)
    if (!dir) return
    appendTo(dir, file, redactedJson({ at: new Date().toISOString(), ...record }) + '\n')
  } catch (err) {
    failed(err, file)
  }
}

/** A detail file that grows during the work, such as a process's stderr. Its name is fixed
 *  at once, so a line can point at it before the first byte; the file appears with that byte. */
export function detailStream(label: string, o: JournalOptions = {}) {
  const file = detailName(label, 'txt')
  const werk = o.werk ?? paths.werk
  let partial = ''
  let chars = 0
  const out = (text: string) => {
    if (!text) return
    try {
      const dir = folder(werk)
      if (!dir) return
      appendTo(dir, file, redact(text))
      chars += text.length
    } catch (err) {
      failed(err, file)
    }
  }
  return {
    file,
    /** Whole lines go out as they come, so a key split over two chunks is still cut out. */
    write(chunk: unknown) {
      partial += String(chunk)
      const at = partial.lastIndexOf('\n')
      if (at < 0 && partial.length < 65_536) return
      const whole = at < 0 ? partial : partial.slice(0, at + 1)
      partial = partial.slice(whole.length)
      out(whole)
    },
    /** Write what is left, and say what the line points at. */
    end(): { file: string; chars: number } | undefined {
      out(partial)
      partial = ''
      return chars ? { file, chars } : undefined
    },
  }
}

/** Keep a copy of a text file under `sessions/`, with secrets removed. */
export function keepFile(name: string, text: string, o: JournalOptions = {}): void {
  try {
    const dir = folder(o.werk ?? paths.werk)
    if (!dir) return
    const path = join(dir, name)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, redact(text))
  } catch (err) {
    failed(err, name)
  }
}

const stopFile = (run: string) => join('stop', `${run.replace(/[^A-Za-z0-9_.-]+/g, '-')}.json`)

/** Say who asks a run to stop, so the run can say it in its end. */
export function askStop(run: string, by: 'you' | 'agent', o: JournalOptions = {}): void {
  journal('run.stop-asked', { run, by }, o)
  keepFile(stopFile(run), JSON.stringify({ by, at: Date.now() }), o)
}

/** Who asked this run to stop after `since`, in words. Undefined when nobody did. */
export function stopAsker(run: string, since: number, werk = paths.werk): string | undefined {
  try {
    const asked = JSON.parse(readFileSync(join(werk, 'journal', stopFile(run)), 'utf8')) as { by: string; at: number }
    if (asked.at >= since) return asked.by === 'you' ? 'the person' : 'an agent'
  } catch {
    // Nobody asked through werk: the signal came from elsewhere.
  }
  return undefined
}

/** Append to a log outside the journal folder, such as a transcript beside a build. The
 *  write must not stop the work it records, so a failure is said and counted. */
export function safeAppend(path: string, text: string): void {
  try {
    appendFileSync(path, text)
  } catch (err) {
    failed(err, path)
  }
}

/** A path as a journal line names it: from the project folder, when it is inside it. */
export function fromProject(path: string, werk = paths.werk): string {
  const rel = relative(dirname(werk), path)
  return rel.startsWith('..') ? path : rel
}
