// What the bottom drawer shows for one step of a run: the sentence, the numbers, the rows, and
// the drawer of one row. See #ui-board. Pure: every function takes what the server sent and
// returns HTML. A value that no record holds is named "not recorded".

import { heldoutSection } from './run-heldout.js'
import {
  banner,
  chips,
  clip,
  dot,
  dur,
  factCells,
  h4,
  many,
  money,
  note,
  NR,
  num,
  sec,
  stats,
  stepLink,
  table,
  when,
  WORD,
} from './run-format.js'
import { sessionTable, sessionView } from './run-session-view.js'
import { decisionsHTML, esc } from './ticket-view.js'

/**
 * @typedef {import('../src/run-view.ts').RunView} RunView
 * @typedef {import('../src/run-view.ts').StepId} StepId
 * @typedef {import('../src/run-view.ts').StepDetail} StepDetail
 * @typedef {import('../src/run-view.ts').TicketRow} TicketRow
 * @typedef {NonNullable<StepDetail['fulls']>[number]} FullRow
 * @typedef {import('../src/run-view-read.ts').SessionRow} SessionRow
 * @typedef {import('./run-session-view.js').SessionData} SessionData
 * @typedef {import('./run-format.js').Column} Column
 * @typedef {{ filter?: Record<string, string>, hoTicket?: string, item: string | null }} SectionUi
 * @typedef {object} Ctx
 * @property {(id: string) => string} tref
 * @property {(card: string) => string} ref
 * @property {(text: string) => string} md
 * @property {Map<string, { title: string }>} tickets
 * @property {string} [spec]
 * @property {string} [cards]
 * @property {string} [approve]
 * @property {string} [base]
 * @property {import('../src/heldout-evidence.ts').EvidenceIndex | null} [heldout]
 * @property {{ key: string, text: string } | null} [output]
 * @property {SessionData | null} [session]
 * @typedef {{ id: string, title: string, state: string, word: string, banner: string, stats: string,
 *   body: string }} ItemView
 * @typedef {{ banner: string, main: string, sub?: string, since?: string, rail?: string,
 *   view?: (item: string) => ItemView | null }} Section
 * @typedef {Omit<Required<StepDetail>, 'sessions'> & { sessions: SessionRow[] }} Detail What a
 *   step's read holds: each step reads its own parts.
 */

/** What is before and after each step. @type {Array<[StepId, StepId]>} */
const FLOW = [
  ['plan.spec', 'plan.outline'],
  ['plan.outline', 'plan.bodies'],
  ['plan.bodies', 'plan.review'],
  ['plan.review', 'plan.checks'],
  ['plan.spec', 'plan.cards'],
  ['plan.checks', 'plan.g1'],
  ['plan.checks', 'build.tickets'],
  ['build.tickets', 'build.merge'],
  ['build.merge', 'build.full'],
  ['build.full', 'build.monitor'],
  ['build.tickets', 'val.freshen'],
  ['val.freshen', 'val.bind'],
  ['val.bind', 'val.run'],
  ['val.run', 'val.rebind'],
  ['val.run', 'judge.judge'],
  ['judge.judge', 'judge.causes'],
  ['judge.causes', 'loop.final'],
  ['build.full', 'loop.redmain'],
  ['build.monitor', 'loop.flaky'],
  ['build.monitor', 'loop.slow'],
  ['loop.final', 'loop.diagnose'],
  ['loop.final', 'build.tickets'],
  ['loop.redmain', 'build.tickets'],
  ['loop.flaky', 'build.tickets'],
  ['loop.slow', 'build.tickets'],
  ['judge.causes', 'end.collect'],
  ['end.collect', 'end.review'],
  ['end.review', 'end.digest'],
  ['end.digest', 'end.g2'],
  ['end.g2', 'end.g3'],
]

const links = (/** @type {RunView} */ map, /** @type {StepId[]} */ ids) =>
  `<ul class="steplinks">${ids.map((k) => `<li>${dot(map.steps[k].state)}${stepLink(k, esc(map.steps[k].name))}</li>`).join('')}</ul>`

/** The rail of every step: what it is, who does it, and its neighbours.
 * @param {RunView} map
 * @param {StepId} id */
export function aboutHTML(map, id) {
  const s = map.steps[id]
  const before = FLOW.filter((e) => e[1] === id).map((e) => e[0])
  const after = FLOW.filter((e) => e[0] === id).map((e) => e[1])
  const who = s.kind === 'person' ? 'a person' : s.kind === 'agent' ? 'agents' : 'the program'
  return (
    sec('About', `<p>${esc(s.about)}</p><p class="dim">Done by: ${who}</p>`) +
    (before.length ? sec('Before', links(map, before)) : '') +
    (after.length ? sec('After', links(map, after)) : '') +
    (id === 'build.overseer' ? sec('Runs beside', links(map, ['build.tickets'])) : '')
  )
}

const plural = (/** @type {number} */ n, /** @type {string} */ one, /** @type {string} */ more = `${one}s`) => many(n, one, more)
const commit = (/** @type {string | undefined} */ c) => `<code>${esc(String(c ?? '').slice(0, 8))}</code>`

/** @type {Record<TicketRow['standing'], [string, string]>} */
const STANDING = {
  merged: ['done', 'merged'],
  building: ['run', 'building'],
  merging: ['run', 'merging'],
  parked: ['you', 'parked'],
  waits: ['wait', 'waits'],
  ready: ['idle', 'ready'],
  archived: ['none', 'archived'],
}

/**
 * @param {TicketRow[]} list
 * @param {Array<Column & { cell: (t: TicketRow) => string | number }>} [extra]
 */
export function ticketTable(list, extra = []) {
  return table(
    [{ h: 'Ticket' }, { h: 'State' }, { h: 'Title' }, { h: 'Passes' }, { h: 'Cost' }, ...extra],
    list.map((t) => {
      const [st, word] = STANDING[t.standing]
      return {
        attr: `data-ticket="${esc(t.id)}"`,
        cells: [esc(t.id), `${dot(st)}${word}`, clip(t.title), num(t.passes), money(t.costUsd), ...extra.map((c) => c.cell(t))],
      }
    }),
    'No ticket.',
  )
}

/** The sentence of an agent step, from its state. */
const agentSentence = (/** @type {RunView['steps'][StepId]} */ s, /** @type {string} */ done) =>
  s.state === 'run'
    ? `${s.name}: a session runs now`
    : s.state === 'fail'
      ? `${s.name}: the last session ended with an error`
      : s.facts.sessions
        ? done
        : s.state === 'none'
          ? 'This run has no record of this step'
          : 'Not started'

const picked = (/** @type {SectionUi} */ ui, /** @type {string} */ key) => ui.filter?.[key]

/** The drawer of the session row a person picked.
 * @param {Detail} detail
 * @param {string} item
 * @param {Ctx} ctx */
function sessionItem(detail, item, ctx) {
  if (!item?.startsWith('s')) return null
  const id = Number(item.slice(1))
  const loaded = ctx.session?.session?.id === id ? ctx.session : null
  const row = detail?.sessions?.find((s) => s.id === id)
  const data = loaded ?? (row && { session: row, verdict: row.verdict })
  return data ? sessionView(data, { tref: ctx.tref, loading: !loaded }) : null
}

const programStats = (/** @type {string} */ at, /** @type {number | undefined} */ ms = undefined) =>
  stats([
    ['Started', ms === undefined ? NR : when(new Date(Date.parse(at) - ms).toISOString())],
    ['Ended', when(at)],
    ['Time used', dur(ms)],
    ['Sessions', 'no agent'],
    ['Cost', 'no agent'],
    ['Model', 'no agent'],
  ])

/** One function per step: `(map, detail, ui, ctx)` → `{ banner, main, rail?, view? }`.
 * The Tickets step is not here: its drawer is the board (board.js).
 * @type {Record<Exclude<StepId, 'build.tickets'>, (map: RunView, d: Detail, ui: SectionUi, ctx: Ctx) => Section>} */
const VIEWS = {
  'plan.spec': (map, d, ui, ctx) => ({
    banner: agentSentence(map.steps['plan.spec'], 'The spec is written'),
    main: `${sessionTable(d.sessions, { item: ui.item })}${h4('Spec')}<div class="td-slice body dr-spec">${
      ctx.spec ? ctx.md(ctx.spec) : '<p class="dim">No spec text is there.</p>'
    }</div>`,
  }),
  'plan.outline': (map, d, ui) => ({
    banner: agentSentence(map.steps['plan.outline'], `The outline gave the tickets of the run`),
    sub: 'The number of rewrites of the outline is not recorded.',
    main: sessionTable(d.sessions, { item: ui.item }),
  }),
  'plan.bodies': (map, d, ui) => {
    // A rewrite is a writer that started after the first review ended.
    const review = map.steps['plan.review'].facts.start
    const rewrite = (/** @type {SessionRow} */ s) => !!review && (s.startedAt ?? '') > review
    const f = picked(ui, 'bodies') ?? 'all'
    const list = d.sessions.filter((s) => f === 'all' || (f === 'rewrite') === rewrite(s))
    const all = new Set(d.sessions.flatMap((s) => s.wrote ?? []))
    const again = new Set(d.sessions.filter(rewrite).flatMap((s) => s.wrote ?? []))
    return {
      banner: agentSentence(
        map.steps['plan.bodies'],
        `${plural(d.sessions.length, 'writer')} wrote ${plural(all.size, 'ticket')}${again.size ? ` and rewrote ${num(again.size)}` : ''}`,
      ),
      sub: 'The tickets of a writer come from the file writes in its log.',
      main:
        chips(
          'bodies',
          [
            ['all', 'All', d.sessions.length],
            ['first', 'First round', d.sessions.filter((s) => !rewrite(s)).length],
            ['rewrite', 'After the review', d.sessions.filter(rewrite).length],
          ],
          f,
        ) +
        sessionTable(list, {
          item: ui.item,
          extra: [
            {
              h: 'Tickets',
              w: 'wide',
              cell: (s) => (s.wrote ? `<span class="ids">${s.wrote.map((t) => esc(t.split('/').pop())).join(' ') || 'none'}</span>` : NR),
            },
          ],
        }),
    }
  },
  'plan.review': (map, d, ui) => ({
    banner: agentSentence(
      map.steps['plan.review'],
      `${plural(d.sessions.length, 'review')}: ${d.sessions.map((s) => s.findings ?? '?').join(', then ')} findings`,
    ),
    main: sessionTable(d.sessions, { item: ui.item, extra: [{ h: 'Findings', cell: (s) => s.findings ?? NR }] }),
  }),
  'plan.checks': (map, d) => ({
    banner: `${map.steps['plan.checks'].result} went on the board`,
    main: `${d.report ? `${h4('Report of the planner')}<div class="final"><p>${esc(d.report)}</p></div>` : ''}${h4('Tickets')}${ticketTable(d.tickets ?? [])}`,
  }),
  'plan.cards': (_map, d, ui, ctx) => ({
    banner: `${plural(d.cards.length, 'choice')} of the planner`,
    sub: 'The records do not say which of them a person accepted.',
    main: table(
      [{ h: 'Card' }, { h: 'Title' }, { h: 'Why', w: 'wide' }],
      d.cards.map((c, i) => ({
        attr: `data-item="c${i}"`,
        on: ui.item === `c${i}`,
        cells: [`#${esc(c.id)}`, clip(c.title), clip(c.why ?? '')],
      })),
      'The planner wrote no card.',
    ),
    view: (item) => {
      const c = item.startsWith('c') && d.cards[Number(item.slice(1))]
      return c
        ? {
            id: `#${c.id}`,
            title: c.title,
            state: 'idle',
            word: 'planner choice',
            banner: banner('idle', 'A choice of the planner', esc(c.why ?? '')),
            stats: '',
            body: c.body ? `<div class="td-slice body">${ctx.md(c.body)}</div>` : note('The record holds no body.'),
          }
        : null
    },
  }),
  'plan.g1': (map) => ({
    banner: map.steps['plan.g1'].state === 'none' ? 'This run did not stop at this gate' : `G1: ${map.steps['plan.g1'].short}`,
    main: note('When the gate is used, a person approves the spec, the tickets and the planner cards here.'),
  }),
  'build.overseer': (_map, d, ui) => {
    /** @type {Record<string, (s: SessionRow) => boolean>} */
    const match = {
      all: () => true,
      denied: (s) => s.verdict?.verdict === 'denied',
      looping: (s) => s.verdict?.verdict === 'looping',
      permission: (s) => s.verdict?.check === 'permission',
      none: (s) => s.verdict?.verdict === 'no verdict',
    }
    const f = picked(ui, 'overseer') ?? 'all'
    const pick = (/** @type {string} */ k) => /** @type {(s: SessionRow) => boolean} */ (match[k] ?? match.all)
    const count = (/** @type {string} */ k) => d.sessions.filter(pick(k)).length
    const list = d.sessions.filter(pick(f)).reverse()
    return {
      banner: `${plural(d.sessions.length, 'call')}: ${num(count('looping'))} found a loop, ${num(count('denied'))} denied a command`,
      sub: `${num(count('permission'))} permission questions, the others are progress checks.`,
      main:
        chips(
          'overseer',
          [
            ['all', 'All', d.sessions.length],
            ['denied', 'Denied', count('denied')],
            ['looping', 'Loop found', count('looping')],
            ['permission', 'Permission', count('permission')],
            ['none', 'No verdict', count('none')],
          ],
          f,
        ) +
        table(
          [
            { h: 'Time' },
            { h: 'Ticket' },
            { h: 'Pass', w: 'wide' },
            { h: 'Check' },
            { h: 'Verdict' },
            { h: 'Reply', w: 'wide' },
            { h: 'Cost', w: 'wide' },
          ],
          list.map((s) => {
            const v = s.verdict
            const st =
              s.state === 'run'
                ? 'run'
                : v?.verdict === 'denied' || v?.verdict === 'looping'
                  ? 'fail'
                  : !v || v.verdict === 'no verdict'
                    ? 'idle'
                    : 'done'
            return {
              attr: `data-item="s${s.id}"`,
              on: ui.item === `s${s.id}`,
              cells: [
                when(s.endedAt ?? s.startedAt),
                esc(s.ticket ?? ''),
                s.pass ?? '',
                v?.check ?? NR,
                `${dot(st)}${s.state === 'run' ? 'running' : (v?.verdict ?? 'not recorded')}`,
                clip(v?.reason ?? ''),
                money(s.costUsd),
              ],
            }
          }),
          'No call matches this filter.',
        ),
    }
  },
  'build.merge': (_map, d, ui, ctx) => {
    const red = d.merges.filter((m) => !m.green)
    const f = picked(ui, 'merge') ?? 'all'
    const list = f === 'all' ? d.merges : red
    return {
      banner: d.merges.length
        ? `${plural(d.merges.length - red.length, 'merge')} were green, ${plural(red.length, 'try', 'tries')} were red`
        : 'No merge yet',
      sub: 'A red try sends the ticket back to the builder.',
      main:
        chips(
          'merge',
          [
            ['all', 'All', d.merges.length],
            ['red', 'Red', red.length],
          ],
          f,
        ) +
        table(
          [{ h: 'Time' }, { h: 'Ticket' }, { h: 'Result' }, { h: 'Time used' }, { h: 'Commit or failed command', w: 'wide' }],
          list.map((m) => ({
            attr: `data-item="m${m.id}"`,
            on: ui.item === `m${m.id}`,
            cells: [
              when(m.at),
              esc(m.ticket),
              `${dot(m.green ? 'done' : 'fail')}${m.green ? 'merged' : m.conflict ? 'conflict' : 'red'}`,
              dur(m.ms),
              m.green ? commit(m.commit) : `<code>${esc(m.cmd ?? '')}</code>`,
            ],
          })),
        ),
      view: (item) => {
        const m = item.startsWith('m') && d.merges.find((x) => x.id === Number(item.slice(1)))
        return m
          ? {
              id: `merge of ${m.ticket}`,
              title: ctx.tickets.get(m.ticket)?.title ?? m.ticket,
              state: m.green ? 'done' : 'fail',
              word: m.green ? 'merged' : 'red',
              banner: banner(
                m.green ? 'done' : 'fail',
                m.green
                  ? `Merged at ${commit(m.commit)}`
                  : m.conflict
                    ? 'Git could not merge the branch'
                    : `Red: ${esc(m.cmd ?? '')}${m.code === undefined ? '' : `, exit ${m.code}`}`,
                m.branch ? `Branch ${esc(m.branch)}` : '',
              ),
              stats: programStats(m.at, m.ms),
              body: `<p class="refs">Ticket: ${ctx.tref(m.ticket)}</p>${m.detail ? `${h4('Output, the last part')}<pre class="td-pre">${esc(m.detail)}</pre>` : note('A green merge keeps no output.')}`,
            }
          : null
      },
    }
  },
  'build.full': (_map, d, ui, ctx) => {
    const red = d.fulls.filter((r) => r.failed.length || r.error)
    const f = picked(ui, 'full') ?? 'all'
    const list = f === 'all' ? d.fulls : red
    const last = d.fulls[0]
    const cmds = [...new Set(d.fulls.flatMap((r) => (r.checks ?? []).map((c) => c.cmd)))].sort()
    /** @returns {[string, string]} */
    const state = (/** @type {FullRow} */ r) =>
      r.running ? ['run', 'running'] : r.failed.length || r.error ? ['fail', r.error ? 'did not run' : 'red'] : ['done', 'green']
    const cell = (/** @type {FullRow} */ r, /** @type {string} */ cmd) => {
      const c = r.checks?.find((k) => k.cmd === cmd)
      return c ? `${dot(c.ok ? 'done' : 'fail')}${dur(c.ms)}` : '<span class="dim">not run</span>'
    }
    return {
      banner: !last
        ? 'No full run yet'
        : last.running
          ? `The full run after ${esc(last.ticket)} runs now`
          : `The last full run was ${state(last)[1]}: after ${esc(last.ticket)}`,
      sub: d.fulls.length ? `${num(red.length)} of ${plural(d.fulls.length, 'run')} were red. A red main line files a repair ticket.` : '',
      main:
        chips(
          'full',
          [
            ['all', 'All', d.fulls.length],
            ['red', 'Red', red.length],
          ],
          f,
        ) +
        table(
          [
            { h: 'Time' },
            { h: 'After' },
            { h: 'Result' },
            ...cmds.map((c, i) => ({ h: esc(c), ...(i ? { w: 'wide' } : {}) })),
            { h: 'Time used' },
          ],
          list.map((r) => ({
            attr: `data-item="f${r.id}"`,
            on: ui.item === `f${r.id}`,
            cells: [when(r.at), esc(r.ticket), `${dot(state(r)[0])}${state(r)[1]}`, ...cmds.map((c) => cell(r, c)), dur(r.ms)],
          })),
        ),
      view: (item) => {
        const r = item.startsWith('f') && d.fulls.find((x) => x.id === Number(item.slice(1)))
        if (!r) return null
        const [st, word] = state(r)
        return {
          id: `full run at ${r.commit.slice(0, 8)}`,
          title: `Full test run after ${r.ticket}`,
          state: st,
          word,
          banner: banner(
            st,
            r.running
              ? 'The tests run now'
              : r.error
                ? `The run did not judge the line: ${esc(r.error)}`
                : r.failed.length
                  ? `Red: ${r.failed.map(esc).join(', ')}`
                  : 'All checks were green',
            `Main line at ${commit(r.commit)}`,
          ),
          stats: programStats(r.at, r.ms),
          body: `<p class="refs">After ticket: ${ctx.tref(r.ticket)}${r.followUp ? ` · repair ticket ${ctx.tref(r.followUp)}` : ''}</p>${(
            r.checks ?? []
          )
            .map(
              (c) =>
                `${h4(`${dot(c.ok ? 'done' : 'fail')}${esc(c.cmd)} · ${dur(c.ms)}${c.flaky ? ' · flaky' : ''}${c.limit ? ' · killed at its limit' : ''}`)}${c.flaky ? `<p class="dim">Red, then green: ${c.flaky.map(esc).join(', ')}</p>` : ''}${c.file ? `<p class="dim src">Output: <code>${esc(c.file)}</code></p>` : ''}`,
            )
            .join('')}`,
        }
      },
    }
  },
  'build.monitor': (_map, d, ui, ctx) => {
    const notes = d.notes.filter((n) => n.type === 'note')
    /** @type {Record<'note' | 'ticket' | 'closed', [string, string]>} */
    const TYPE = { note: ['you', 'note to you'], ticket: ['done', 'ticket'], closed: ['none', 'no ticket can fix it'] }
    return {
      banner: `${plural(notes.length, 'note')} ask you to look, ${plural(d.notes.filter((n) => n.type === 'ticket').length, 'case')} became tickets`,
      sub: 'A note is a case that the monitor cannot fix.',
      main:
        table(
          [{ h: 'Time' }, { h: 'Type' }, { h: 'Case' }, { h: 'Text', w: 'wide' }, { h: 'Ticket' }],
          d.notes.map((n) => ({
            attr: `data-item="n${n.id}"`,
            on: ui.item === `n${n.id}`,
            cells: [when(n.at), `${dot(TYPE[n.type][0])}${TYPE[n.type][1]}`, esc(n.key), clip(n.text), esc(n.ticket ?? '')],
          })),
          'The monitor found nothing.',
        ) + `${h4('Sessions of the monitor')}${sessionTable(d.sessions, { item: ui.item, empty: 'No session ran.' })}`,
      view: (item) => {
        const n = item.startsWith('n') && d.notes.find((x) => x.id === Number(item.slice(1)))
        if (!n) return null
        return {
          id: n.key,
          title: n.text,
          state: TYPE[n.type][0],
          word: TYPE[n.type][1],
          banner: banner(
            TYPE[n.type][0],
            n.type === 'note'
              ? 'The monitor asks you to look'
              : n.type === 'ticket'
                ? `The monitor filed ${esc(n.ticket)}`
                : 'No ticket can fix it',
            esc(n.why ?? n.text),
          ),
          stats: programStats(n.at),
          body: n.ticket ? `<p class="refs">Ticket: ${ctx.tref(n.ticket)}</p>` : note('No agent session belongs to this note.'),
        }
      },
    }
  },
  'val.freshen': (_map, d, ui) => ({
    banner: d.sessions.length ? `${plural(d.sessions.length, 'session')} rewrote steps` : 'No step needed a rewrite',
    main: sessionTable(d.sessions, { item: ui.item, empty: 'A step is rewritten only when a card it came from changed.' }),
  }),
  'val.bind': (map, d, ui) => ({
    banner: agentSentence(map.steps['val.bind'], `${plural(d.sessions.length, 'session')} wrote missing tests`),
    sub: map.steps['val.bind'].state === 'none' ? 'Every step had a kept test.' : '',
    main: sessionTable(d.sessions, { item: ui.item, empty: 'No test was missing.' }),
  }),
  'val.run': (map, d, ui, ctx) => heldoutSection(map, d, ui, ctx),
  'val.rebind': (_map, d, ui) => ({
    banner: d.sessions.length ? `${plural(d.sessions.length, 'session')} wrote new tests for red steps` : 'No red step needed a new test',
    main: sessionTable(d.sessions, { item: ui.item }),
  }),
  'judge.judge': (map, d, ui, ctx) => {
    const reds = map.steps['judge.judge'].short
    return {
      banner: d.judged.length
        ? `The judge ruled on ${plural(d.judged.length, 'red step')}`
        : d.sessions.length
          ? `${plural(d.sessions.length, 'session')}`
          : `No session of the judge is recorded. ${reds}`,
      sub: 'A product fault becomes a follow-up ticket. A wrong step is rewritten or dropped.',
      main:
        table(
          [{ h: 'Time' }, { h: 'Step' }, { h: 'Ticket' }, { h: 'Verdict' }, { h: 'Action' }, { h: 'Why', w: 'wide' }],
          d.judged.map((j, i) => ({
            attr: `data-item="j${i}"`,
            on: ui.item === `j${i}`,
            cells: [when(j.at), clip(j.step), esc(j.id), esc(j.verdict ?? 'none'), esc(j.action), clip(j.why)],
          })),
          'No ruling is recorded.',
        ) + `${h4('Sessions')}${sessionTable(d.sessions, { item: ui.item, empty: 'No session ran.' })}`,
      view: (item) => {
        const j = item.startsWith('j') && d.judged[Number(item.slice(1))]
        if (!j) return null
        return {
          id: `ruling on ${j.id}`,
          title: j.step,
          state: j.action === 'product' ? 'fail' : j.action === 'question' ? 'you' : 'done',
          word: j.action,
          banner: banner(
            j.action === 'product' ? 'fail' : j.action === 'question' ? 'you' : 'done',
            `Verdict: ${esc(j.verdict ?? 'none')} · ${esc(j.action)}`,
            '',
          ),
          stats: '',
          body: `<p class="refs">Ticket: ${ctx.tref(j.id)}${j.followUp ? ` · follow-up ${ctx.tref(j.followUp)}` : ''}</p>${h4('Why')}<p>${esc(j.why)}</p>${j.card ? `${h4('Card')}<p>${ctx.ref(j.card)} ${j.quote ? `<span class="dim">“${esc(j.quote)}”</span>` : ''}</p>` : ''}`,
        }
      },
    }
  },
  'judge.causes': (_map, d, ui, _ctx) => ({
    banner: d.groups.length ? `${plural(d.groups.length, 'group')} of red steps` : 'No group is recorded',
    main:
      table(
        [{ h: 'Time' }, { h: 'Cause' }, { h: 'Steps' }, { h: 'Summary', w: 'wide' }, { h: 'Why', w: 'wide' }],
        d.groups.map((g, i) => ({
          attr: `data-item="g${i}"`,
          on: ui.item === `g${i}`,
          cells: [
            when(g.at),
            `<b class="cz ${esc(g.cause ?? '')}">${esc(g.cause ?? 'not named')}</b>`,
            num(g.steps.length),
            clip(g.summary),
            clip(g.why),
          ],
        })),
        'No final run grouped a red step.',
      ) + `${h4('Sessions')}${sessionTable(d.sessions, { item: ui.item, empty: 'No session ran.' })}`,
    view: (item) => {
      const g = item.startsWith('g') && d.groups[Number(item.slice(1))]
      if (!g) return null
      return {
        id: `group of ${plural(g.steps.length, 'step')}`,
        title: g.summary,
        state: g.cause === 'product' ? 'fail' : 'wait',
        word: g.cause ? `cause: ${g.cause}` : 'no cause',
        banner: banner(
          g.cause === 'product' ? 'fail' : 'wait',
          `Cause: ${esc(g.cause ?? 'not named')}`,
          plural(g.steps.length, 'red step'),
        ),
        stats: '',
        body: `${h4('Why')}<p>${esc(g.why)}</p>${h4('Steps')}<ul class="slist">${g.steps.map((x) => `<li>${stepLink('val.run', esc(x.split(' ')[0]), `h${x.split(' ')[0]}`)} ${esc(x.split(' ').slice(1).join(' '))}</li>`).join('')}</ul>`,
      }
    },
  }),
  'loop.final': (_map, d) => filed(d, 'A red step with a product cause becomes a follow-up ticket.'),
  'loop.redmain': (_map, d) => filed(d, 'A red main line becomes a repair ticket.'),
  'loop.flaky': (_map, d) => filed(d, 'The run monitor files these.'),
  'loop.slow': (_map, d) => filed(d, 'The run monitor files these.'),
  'loop.gap': (_map, d) => filed(d, 'A small grader gap on the last pass becomes a ticket.'),
  'loop.person': (_map, d, _ui, _ctx) => {
    const out = filed(d, 'A rejected decision or a follow-up record.')
    out.main += `${h4('Follow-up records')}${table(
      [{ h: 'Time' }, { h: 'Ticket' }, { h: 'Class' }, { h: 'Why', w: 'wide' }],
      d.followups.map((f) => ({ attr: `data-ticket="${esc(f.ticket)}"`, cells: [when(f.at), esc(f.ticket), esc(f.class), clip(f.why)] })),
      'No record.',
    )}`
    return out
  },
  'loop.diagnose': (_map, d, ui) => ({
    banner: d.tickets.length
      ? `${plural(d.tickets.length, 'parked ticket')} with red steps`
      : d.sessions.length
        ? `${plural(d.sessions.length, 'session')}`
        : 'No parked ticket needs a diagnosis',
    main: `${ticketTable(d.tickets)}${h4('Sessions')}${sessionTable(d.sessions, { item: ui.item, empty: 'No session is recorded.' })}`,
  }),
  'end.collect': (_map, d, ui, ctx) => decisionView(d, ui, ctx),
  'end.review': (map, d, ui, _ctx) => {
    const done = d.decisions.filter((x) => x.card || x.noCard)
    return {
      banner: agentSentence(map.steps['end.review'], `${num(done.length)} of ${plural(d.decisions.length, 'decision')} are settled`),
      sub: d.sessions.length ? '' : `${plural(d.decisions.length, 'decision')} wait for it.`,
      main: `${sessionTable(d.sessions, { item: ui.item, empty: 'The review did not run yet.' })}${h4('Settled decisions')}${table(
        [{ h: 'Ticket' }, { h: 'Decision' }, { h: 'Card' }],
        done.map((x) => ({
          attr: `data-nav="end.collect" data-item="d${d.decisions.indexOf(x)}"`,
          cells: [
            esc(x.ticket),
            clip(x.title ?? x.rule),
            x.card ? `#${esc(x.card)}${x.amend ? ' (amend)' : ''}` : `no card: ${clip(x.noCard)}`,
          ],
        })),
        'No decision is settled yet.',
      )}`,
    }
  },
  'end.digest': (map, d, _ui, ctx) => ({
    banner:
      d.digest && map.steps['end.digest'].state === 'done' ? 'The digest of the last run end' : 'No digest is written for this run yet',
    sub: 'The digest is written when the run ends.',
    main: `${toJudge(d)}${d.digest ? `${h4('Digest')}<div class="td-slice body">${ctx.md(d.digest)}</div>` : ''}`,
  }),
  'end.g2': (_map, d, _ui, ctx) => {
    const g = d.gate ?? {}
    const passed = !!g.passed && (!g.waiting || g.passed === g.waiting)
    return {
      banner: passed ? 'G2 passed' : g.waiting ? 'G2 waits for you' : 'Not ready: the run has not ended at this gate',
      sub: esc(g.reason ?? ''),
      main: `${ctx.approve}${h4('What you judge, as of now')}${toJudge(d)}${
        ctx.cards ? `${h4('Cards for G2')}<div class="td-slice body">${ctx.md(ctx.cards)}</div>` : ''
      }`,
    }
  },
  'end.g3': () => ({
    banner: 'This gate is not built',
    main: note('When it is built, this place shows the measure of the released product and your decision.'),
  }),
}

/** @param {Detail} d */
function toJudge(d) {
  const c = d.counts ?? { red: 0, parked: 0, notes: 0, open: 0 }
  const row = (/** @type {string} */ what, /** @type {number} */ n, /** @type {string} */ at, /** @type {string} */ label) => ({
    cells: [what, num(n), stepLink(at, `${label} ›`)],
  })
  return table(
    [{ h: 'Item' }, { h: 'Count now' }, { h: 'Where' }],
    [
      row('Red held-out steps', c.red, 'val.run', 'Run the steps'),
      row('Parked tickets', c.parked, 'build.tickets', 'Tickets'),
      row('Notes of the run monitor', c.notes, 'build.monitor', 'Run monitor'),
      row('Decisions with no card', c.open, 'end.collect', 'Collect decisions'),
    ],
  )
}

/**
 * @param {Detail} d
 * @param {string} sub
 */
function filed(d, sub) {
  const list = d.tickets
  const merged = list.filter((t) => t.standing === 'merged').length
  const parked = list.filter((t) => t.standing === 'parked').length
  return {
    banner: list.length
      ? `${plural(list.length, 'ticket')} filed: ${num(merged)} merged${parked ? `, ${num(parked)} parked` : ''}`
      : 'No ticket was filed here',
    sub,
    main: ticketTable(list, [
      { h: 'Follows', w: 'wide', cell: (t) => esc(t.followUpOf ?? '') },
      { h: 'Filed', w: 'wide', cell: (t) => when(t.filedAt) },
    ]),
  }
}

/**
 * @param {Detail} d
 * @param {SectionUi} ui
 * @param {Ctx} ctx
 * @returns {Section}
 */
function decisionView(d, ui, ctx) {
  const all = d.decisions.map((x, i) => ({ ...x, i }))
  const f = picked(ui, 'decisions') ?? 'all'
  const list = all.filter((x) => f === 'all' || x.by === f)
  const open = all.filter((x) => !x.card && !x.noCard).length
  return {
    banner: all.length
      ? `${plural(all.length, 'decision')} collected, ${num(open)} with no card yet`
      : 'No agent of this run recorded a decision',
    main:
      chips(
        'decisions',
        [
          ['all', 'All', all.length],
          ['builder', 'By a builder', all.filter((x) => x.by === 'builder').length],
          ['arbiter', 'By the arbiter', all.filter((x) => x.by === 'arbiter').length],
        ],
        f,
      ) +
      table(
        [{ h: 'Time' }, { h: 'Ticket' }, { h: 'By', w: 'wide' }, { h: 'Decision' }, { h: 'Question', w: 'wide' }],
        list.map((x) => ({
          attr: `data-item="d${x.i}"`,
          on: ui.item === `d${x.i}`,
          cells: [when(x.at), esc(x.ticket), esc(x.by), clip(x.title ?? x.rule), clip(x.question)],
        })),
      ),
    view: (item) => {
      const x = item.startsWith('d') && d.decisions[Number(item.slice(1))]
      if (!x) return null
      const gone = x.superseded !== undefined
      const asks = x.blocking && !gone
      const st = x.card || x.noCard || gone ? 'done' : asks ? 'you' : 'wait'
      return {
        id: `${x.ticket} ${x.decision}`,
        title: x.question,
        state: st,
        word: x.card ? 'on a card' : x.noCard ? 'no card' : gone ? 'replaced' : asks ? 'question for you' : 'no card yet',
        banner: banner(
          st,
          x.card
            ? `On the card #${esc(x.card)}`
            : x.noCard
              ? 'No card records it'
              : gone
                ? 'A later verdict on the step replaced this question'
                : 'This decision is not on the map',
          esc(x.noCard ?? x.superseded ?? ''),
        ),
        stats: '',
        body: `<p class="refs">Ticket: ${ctx.tref(x.ticket)}</p>${decisionsHTML([x], { ref: ctx.ref })}`,
      }
    },
  }
}

/** The bottom drawer of one step: `{ name, state, live, rail, banner, stats, main, item, teaser }`.
 *  `detail` is what /api/run/step sent, or null while it loads.
 * @param {RunView} map
 * @param {StepId} id
 * @param {Detail | null} detail
 * @param {SectionUi} ui
 * @param {Ctx} ctx */
export function stepSection(map, id, detail, ui, ctx) {
  const s = map.steps[id]
  const stage = map.stages.find((g) => id.startsWith(`${g.id}.`) && !(g.id === 'end' && id.startsWith('end.g')))?.name ?? 'Gates'
  const stageName = id.startsWith('loop.') ? 'Follow-up loop' : id.startsWith('val.') ? 'Final held-out run' : stage
  const base = {
    path: `${map.run} · ${stageName.toLowerCase()} / ${s.name.toLowerCase()}`,
    name: s.name,
    state: s.state,
    live: s.state === 'run',
    rail: aboutHTML(map, id),
    teaser: `${s.name.toLowerCase()} list`,
  }
  const numbers = factCells(s.facts, s.kind, { running: s.state === 'run' })
  if (!detail)
    return {
      ...base,
      banner: banner(s.state, `${esc(s.name)}: ${WORD[s.state]}`),
      stats: numbers,
      main: '<p class="dim">Loading…</p>',
      item: null,
    }
  const v = VIEWS[/** @type {keyof typeof VIEWS} */ (id)](map, detail, ui, ctx)
  const item = ui.item ? (sessionItem(detail, ui.item, ctx) ?? v.view?.(ui.item) ?? null) : null
  return {
    ...base,
    rail: base.rail + (v.rail ?? ''),
    banner: banner(s.state, v.banner, v.sub ?? '', v.since ?? ''),
    stats: numbers,
    main: v.main,
    item,
  }
}

// ---------- the ticket drawer ----------

/** @type {Array<[RegExp, RegExp]>} */
const BOX_SESSION = [
  [/^(impl|resolve)$/, /^(pass|resolve)-/],
  [/^grader$/, /^grade-/],
  [/^review:/, /^(review|visual)-/],
  [/^heldout$/, /^heldout-/],
]

/** The sessions behind one box of a pass: the same build, the same pass, the box's kind.
 * @param {SessionRow[]} sessions
 * @param {string} build
 * @param {number} pass
 * @param {string} key */
export function boxSessions(sessions, build, pass, key) {
  const name = BOX_SESSION.find((pair) => pair[0].test(key))?.[1]
  return name ? sessions.filter((s) => s.build === build && s.pass === pass && name.test(s.name)) : []
}

/**
 * @param {SessionRow[]} sessions
 * @param {number} sess
 */
export function boxSessionsHTML(sessions, sess) {
  if (!sessions.length) return ''
  return `<div class="slogs">${sessions.map((s) => `<button type="button" class="slog${s.id === sess ? ' on' : ''}" data-item="s${s.id}">${esc(s.name)} · log ›</button>`).join('')}</div>`
}

/** The sessions of a ticket, and the overseer calls that its cost also holds. `data`: what
 *  /api/run/ticket sent, or undefined while it loads.
 * @param {{ sessions: SessionRow[], overseer: { calls: number, costUsd: number } } | null | undefined} data
 * @param {string | null} sess */
export function ticketSessionsHTML(data, sess) {
  if (!data) return `${h4('Sessions')}<p class="dim">Loading…</p>`
  const o = data.overseer
  return `${h4('Sessions')}${sessionTable(data.sessions, { item: sess ? `s${sess}` : null, empty: 'No session is recorded.' })}${
    o.calls ? `<p class="dim">Also ${many(o.calls, 'overseer call')}, ${money(o.costUsd)}. The cost of the ticket holds them.</p>` : ''
  }`
}

/** The tab a ticket opens on. `loaded`: its passes were read; `report`: one of them wrote a
 *  report.
 * @param {{ column: string, live?: boolean, passes?: number }} t */
export function defaultTab(t, { loaded = false, rows = 0, report = false } = {}) {
  if (t.column === 'building' || t.live) return 'pipeline'
  if (loaded) return t.column === 'done' && report ? 'report' : rows ? 'pipeline' : 'ticket'
  return t.passes ? 'pipeline' : 'ticket'
}

export const ticketTabsHTML = (/** @type {string} */ tab) =>
  `<div class="dtabs" role="tablist">${[
    ['ticket', 'Ticket'],
    ['pipeline', 'Pipeline'],
    ['report', 'Report'],
  ]
    .map(
      ([v, label]) =>
        `<button type="button" role="tab" class="dtab${v === tab ? ' on' : ''}" data-dtab="${v}" aria-selected="${v === tab}">${label}</button>`,
    )
    .join('')}</div>`

/** Lines of the stream between the program and the agent: they say nothing to a reader. */
const PROTOCOL = /^\{"type":"(rate_limit_event|control_request|control_response|keep_alive|tool_progress)"/

/** The log of the planner, under its step names.
 * @param {Array<{ step: string, text: string }> | null | undefined} lines
 * @param {Record<string, string>} names */
export function planLogHTML(lines, names) {
  const shown = lines?.filter((l) => !PROTOCOL.test(l.text))
  if (!shown?.length) return ''
  let step = null
  const out = []
  for (const l of shown) {
    if (l.step !== step) out.push(`<div class="tl step">${esc(names[l.step] ?? l.step)}</div>`)
    step = l.step
    out.push(`<div class="tl"><span class="tl-at"></span><span>${esc(l.text)}</span></div>`)
  }
  return `${h4('Log of the planner')}<div class="td-log dr-log" aria-live="polite">${out.join('')}</div>`
}
