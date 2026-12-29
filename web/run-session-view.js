// One agent session: its state, its numbers, what it wrote or answered, and its log. The same
// view in the drawer of every step and of a ticket. See #ui-board. Pure.

import { banner, dot, dur, h4, money, note, NR, num, stats, table, when } from './run-format.js'
import { esc } from './ticket-view.js'

/**
 * @typedef {import('../src/run-view-read.ts').SessionRow} SessionRow
 * @typedef {import('../src/run-session.ts').SessionLogLine} SessionLogLine
 * @typedef {{ session: SessionRow, transcript?: import('../src/run-session.ts').Transcript,
 *   verdict?: import('../src/run-session.ts').OverseerVerdict }} SessionData
 */

/** @type {Record<string, [string, string, string]>} */
const STATES = {
  ok: ['done', 'done', 'The session ended well'],
  run: ['run', 'running', 'The session runs now'],
  lost: ['idle', 'no end', 'No end is recorded, and no process runs it'],
  stopped: ['wait', 'stopped', 'The session was stopped'],
  error: ['fail', 'error', 'The session ended with an error'],
}

/** `[state, word, sentence]` of a session. */
export const sessionState = (/** @type {SessionRow} */ s) => /** @type {[string, string, string]} */ (STATES[s.state] ?? STATES.lost)

/** What a session is, in words: its role, and the number its name ends with.
 * @param {SessionRow} s */
export function sessionTitle(s) {
  const n = /^(?:body-writer|pass|grade|review|visual|overseer)-(\d+)/.exec(s.name)?.[1]
  return `${s.role}${n ? ` ${n}` : ''}${s.pass && s.role !== 'Builder' ? `, pass ${s.pass}` : ''}`
}

const clockOf = (/** @type {string | undefined} */ at) => {
  const d = new Date(at ?? '')
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString([], { hour12: false })
}

/** @param {SessionLogLine[]} lines */
export function logHTML(lines, { cut = 0, running = false } = {}) {
  if (!lines.length) return note(running ? 'The session wrote no line yet.' : 'The log holds no line that can be shown.')
  return `${h4(`Log${cut ? ` · the last ${num(lines.length)} lines, ${num(cut)} earlier lines are in the file` : ''}`)}<div class="td-log dr-log" aria-live="polite">${lines
    .map((l) => `<div class="tl"><span class="tl-at">${clockOf(l.at)}</span><span>${esc(l.text)}</span></div>`)
    .join('')}</div>`
}

/** A table of sessions; `extra`: more columns as `{ h, w?, cell(s) }`.
 * @param {SessionRow[]} list
 * @param {{ item?: string | null, empty?: string,
 *   extra?: Array<{ h: string, w?: string, cell: (s: SessionRow) => string | number }> }} [options] */
export function sessionTable(list, { item, extra = [], empty = 'This run has no session here.' } = {}) {
  return table(
    [{ h: 'Session' }, { h: 'State' }, { h: 'Started' }, { h: 'Time used' }, { h: 'Turns', w: 'wide' }, { h: 'Cost' }, ...extra],
    list.map((s) => {
      const [st, word] = sessionState(s)
      return {
        attr: `data-item="s${s.id}"`,
        on: item === `s${s.id}`,
        cells: [
          `${esc(sessionTitle(s))}${s.ticket ? ` <span class="dim">${esc(s.ticket)}</span>` : ''}`,
          `${dot(st)}${word}`,
          when(s.startedAt),
          dur(s.ms),
          s.turns ?? NR,
          money(s.costUsd),
          ...extra.map((c) => c.cell(s)),
        ],
      }
    }),
    empty,
  )
}

export const sessionCells = (/** @type {SessionRow} */ s) =>
  stats([
    ['Started', when(s.startedAt)],
    ['Ended', s.state === 'run' ? '<span class="pulse"></span> running' : when(s.endedAt)],
    ['Time used', dur(s.ms)],
    ['Turns', s.turns ?? NR],
    ['Cost', money(s.costUsd)],
    ['Model', s.model ? esc(s.model.replace('claude-', '').replace(/\[.*\]$/, '')) : NR],
  ])

/** @param {SessionData} data */
function verdictHTML(data) {
  const { verdict, transcript } = data
  if (verdict)
    return `${h4('Reply of the overseer')}<p class="reply">${verdict.reason ? esc(verdict.reason) : NR}</p>${note('The log of an overseer call holds only the reply. The question is not recorded.')}`
  const j = transcript?.json
  if (!j || !(j.verdict || j.cause || j.why || j.title)) return ''
  const head = j.verdict
    ? `Verdict: <b>${esc(j.verdict)}</b>. `
    : j.cause
      ? `Cause: <b>${esc(typeof j.cause === 'string' ? j.cause : JSON.stringify(j.cause))}</b>. `
      : ''
  return `${h4('Answer')}<p>${head}${esc(j.why ?? j.title ?? '')}</p>${j.card ? `<p class="dim">Card: #${esc(j.card)}</p>` : ''}`
}

/** The drawer of one session. `data`: what /api/run/session sent, or `{ session }` while it
 *  loads. `tref`: a ticket link.
 * @param {SessionData} data
 * @param {{ tref: (id: string) => string, loading?: boolean }} options */
export function sessionView(data, { tref, loading = false }) {
  const s = data.session
  const t = data.transcript
  const [st, word, sentence] = sessionState(s)
  const wrote = t?.wrote?.length ? `${h4(`Tickets it wrote · ${t.wrote.length}`)}<p class="refs">${t.wrote.map(tref).join(' ')}</p>` : ''
  const findings = t?.findings
    ? `${h4(`Findings · ${t.findings.length}`)}<div class="findings">${t.findings
        .slice(0, 200)
        .map(
          (f) =>
            `<div class="finding"><span class="sev ${/high|major|critical/i.test(f.severity ?? '') ? 'major' : /medium|minor/i.test(f.severity ?? '') ? 'minor' : 'note'}">${esc(f.severity ?? 'note')}</span>${f.ticket ? `<b>${esc(f.ticket)}</b> ` : ''}${esc(f.text)}</div>`,
        )
        .join('')}</div>`
    : ''
  const final =
    t?.final && !t.json && !t.findings && !data.verdict ? `${h4('Final reply')}<div class="final">${esc(t.final.slice(0, 4000))}</div>` : ''
  const log = loading
    ? '<p class="dim">Loading the log…</p>'
    : data.verdict
      ? ''
      : t
        ? logHTML(t.log, { cut: t.cut, running: s.state === 'run' })
        : note(s.file ? 'The transcript file is not there.' : 'This session has no transcript of its own in the records.')
  return {
    id: s.ticket ? `${s.ticket} · ${s.name}` : s.name,
    title: sessionTitle(s),
    state: st,
    word,
    banner: banner(st, sentence, s.error ? esc(s.error) : s.result && s.result !== 'ok' ? `The pipeline recorded: ${esc(s.result)}` : ''),
    stats: sessionCells(s),
    body: `${s.ticket ? `<p class="refs">Ticket: ${tref(s.ticket)}</p>` : ''}${verdictHTML(data)}${wrote}${findings}${log}${final}${
      s.file ? `<p class="dim src">File: <code>${esc(s.file)}</code></p>` : ''
    }`,
  }
}
