// The "Run the steps" drawer: the passes of the final held-out run, then the newest pass as a
// list of steps beside a matrix with one group per ticket, and the drawer of one step with its
// result in every pass. A row and a dot open the same step.
// See #ui-board-plan-heldout and #val-heldout-evidence. Pure.

import { banner, chips, dot, dur, h4, many, note, NR, num, stats, table, when } from './run-format.js'
import { esc } from './ticket-view.js'

/**
 * @typedef {import('../src/heldout-evidence.ts').EvidenceIndex} EvidenceIndex
 * @typedef {import('../src/heldout-evidence.ts').EvidenceStep} EvidenceStep
 * @typedef {EvidenceStep['state']} StepState
 * @typedef {import('../src/run-view.ts').RunView} RunView
 * @typedef {import('../src/run-view.ts').PassRow} PassRow
 * @typedef {import('../src/run-view.ts').PassStep} PassStep
 * @typedef {EvidenceIndex & { history?: import('../src/run-view.ts').PassHistory }} HeldoutIndex
 * @typedef {{ filter?: Record<string, string>, hoTicket?: string, item: string | null }} HeldoutUi
 * @typedef {{ heldout?: HeldoutIndex | null, output?: { key: string, text: string } | null, base?: string,
 *   tref: (id: string) => string }} HeldoutCtx
 */

/** @type {Record<StepState, string>} */
export const STEP_WORD = { pass: 'passed', fail: 'red', running: 'running', waiting: 'waiting', 'not-run': 'not run' }
/** @type {Record<StepState, string>} */
const STATE = { pass: 'done', fail: 'fail', running: 'run', waiting: 'idle', 'not-run': 'none' }
/** @type {Record<NonNullable<PassStep['change']>, string>} */
const CHANGE = { 'new-red': 'new red', fixed: 'fixed', 'still-red': 'still red', 'not-run': 'not run' }
/** The last lines of a step's output the drawer shows; the whole output is one click away. */
export const TAIL_LINES = 120
const IMAGE = /\.(png|jpe?g|gif|webp)$/i

/** @type {Record<string, (s: EvidenceStep) => boolean>} */
const MATCH = {
  attention: (s) => s.state === 'fail' || s.state === 'running',
  fail: (s) => s.state === 'fail',
  'not-run': (s) => s.state === 'not-run',
  all: () => true,
}

const tally = (/** @type {EvidenceStep[]} */ steps) => {
  const c = { pass: 0, fail: 0, running: 0, waiting: 0, 'not-run': 0 }
  for (const s of steps) c[s.state]++
  return c
}

/** The address of one file of a step's test, under the project's prefix.
 * @param {string} run
 * @param {string} label
 * @param {string} step
 * @param {string} name */
export const evidenceHref = (run, label, step, name, base = '') =>
  `${base}/api/plan/heldout-file?run=${encodeURIComponent(run)}&label=${encodeURIComponent(label)}&step=${encodeURIComponent(step)}&name=${encodeURIComponent(name)}`

/** The name of a step's output in `ctx.output`: it changes when the step's test ends again. */
export const outputKey = (/** @type {EvidenceIndex} */ index, /** @type {EvidenceStep} */ step) =>
  `${step.label ?? index.label}/${step.id}/${step.files.length}/${step.state}`

/** The last lines of a text, with the number of lines left out.
 * @param {string} text */
export function tail(text, lines = TAIL_LINES) {
  const all = text.split('\n')
  return all.length > lines ? `… ${all.length - lines} earlier lines\n${all.slice(-lines).join('\n')}` : text
}

const bar = (/** @type {Record<StepState, number>} */ c, /** @type {number} */ total) =>
  `<div class="pbar">${/** @type {StepState[]} */ (['pass', 'fail', 'not-run', 'running']).map((k) => `<i class="${k}" style="width:${total ? (100 * c[k]) / total : 0}%"></i>`).join('')}</div>`

/**
 * @param {EvidenceStep[]} steps
 * @param {HeldoutUi} ui
 */
function matrix(steps, ui, /** @type {(s: EvidenceStep) => PassStep | null | undefined} */ passed) {
  const tickets = [...new Set(steps.map((s) => s.ticket))]
  return tickets
    .map((t) => {
      const mine = steps.filter((s) => s.ticket === t)
      const red = mine.filter((s) => s.state === 'fail').length
      return `<div class="ho-tile${t === ui.hoTicket ? ' on' : ''}${red ? ' hasred' : ''}"><button type="button" class="ho-tid" data-ho-ticket="${esc(t)}" title="Show only the steps of ${esc(t)}">${esc(t.split('/').pop())}</button><span class="ho-red">${red ? `${red}×` : ''}</span><span class="ho-dots">${mine
        .map((s) => {
          const p = passed(s)
          const change = p?.change === 'new-red' || p?.change === 'fixed' ? p.change : ''
          const word = `${STEP_WORD[s.state]}${change ? `, ${CHANGE[change]}` : ''}${p?.rewritten ? ', new text' : ''}`
          return `<button type="button" class="ho-dot ${s.state}${change ? ` chg-${change}` : ''}${`h${s.id}` === ui.item ? ' on' : ''}" data-item="h${esc(s.id)}" title="${esc(`${s.id} ${word}: ${s.title}`)}" aria-label="${esc(`Step ${s.id}, ${word}`)}"></button>`
        })
        .join('')}</span></div>`
    })
    .join('')
}

/**
 * @param {RunView} map
 * @param {HeldoutIndex} index
 * @param {EvidenceStep} s
 * @param {HeldoutCtx} ctx
 * @param {number} pass the number of the newest pass, 0 when it is not known
 */
function stepView(map, index, s, ctx, pass) {
  const st = STATE[s.state]
  const files = s.files.filter((f) => f !== 'output.txt')
  const images = files.filter((f) => IMAGE.test(f))
  const others = files.filter((f) => !IMAGE.test(f))
  const href = (/** @type {string} */ name) => esc(evidenceHref(map.run, s.label ?? index.label, s.id, name, ctx.base))
  const key = outputKey(index, s)
  const open = s.state === 'waiting' || s.state === 'running'
  const output = s.files.includes('output.txt')
    ? `<pre class="ho-pre" data-ho-out="${esc(key)}">${ctx.output?.key === key ? esc(ctx.output.text) : 'Loading…'}</pre>`
    : note(open ? 'The test has not ended.' : 'No output was kept.')
  const sentence = {
    pass: 'The step passed',
    fail: 'The step is red',
    running: 'The test runs now',
    waiting: 'The step waits for its turn',
    'not-run': 'The test writer could not run this step',
  }[s.state]
  return {
    id: `step ${s.id}`,
    title: s.title,
    state: st,
    word: STEP_WORD[s.state],
    banner: banner(
      st,
      sentence,
      `In ${pass ? `pass ${pass}` : esc(index.label)}${s.label?.endsWith('-judged') ? ', where the judge ran it again' : ''}`,
    ),
    stats: stats([
      ['Started', s.startedAt ? when(s.startedAt) : NR],
      ['Ended', s.endedAt ? when(s.endedAt) : NR],
      ['Time used', s.ms === undefined ? NR : dur(s.ms)],
      ['Sessions', 'no agent'],
      ['Cost', 'no agent'],
      ['Model', 'no agent'],
    ]),
    body: `<p class="refs">Ticket: ${ctx.tref(s.ticket)}</p>${historyHTML(index.history?.[s.id])}${h4('Scenario')}<pre class="ho-pre">${esc(s.text)}</pre>${h4(
      `Output${s.files.includes('output.txt') ? ` <a href="${href('output.txt')}" target="_blank" rel="noopener">whole output</a>` : ''}`,
    )}${output}${
      images.length
        ? `${h4('Screenshots')}<div class="ho-shots">${images.map((f) => `<a href="${href(f)}" target="_blank" rel="noopener"><img src="${href(f)}" alt="${esc(f)}" loading="lazy"><span>${esc(f)}</span></a>`).join('')}</div>`
        : ''
    }${others.length ? `${h4('Files')}<ul class="ho-files">${others.map((f) => `<li><a href="${href(f)}" target="_blank" rel="noopener">${esc(f)}</a></li>`).join('')}</ul>` : ''}`,
  }
}

/** The result of one step in every pass, newest first. Nothing to compare with one pass.
 * @param {Array<PassStep | null> | undefined} history */
function historyHTML(history) {
  if (!history || history.length < 2) return ''
  const rows = history.flatMap((p, i) =>
    p
      ? [
          {
            cells: [
              num(i + 1),
              `${dot(STATE[p.state])}${STEP_WORD[p.state]}`,
              p.change ? CHANGE[p.change] : '',
              p.rewritten ? '<span class="ho-newtext">rewritten</span>' : '',
            ],
          },
        ]
      : [],
  )
  return `${h4('This step in each pass')}${table(
    [{ h: 'Pass' }, { h: 'Result' }, { h: 'Change' }, { h: 'Text' }],
    rows.reverse(),
    'No pass holds this step.',
  )}${history.some((p) => p?.rewritten) ? note('The text of this step was rewritten. A change of its result at that pass is not progress of the product.') : ''}`
}

/** @param {NonNullable<PassRow['since']>} since */
const sinceText = (since) =>
  `${num(since.fixed)} fixed${since.fixedByText ? ` (${num(since.fixedByText)} by a new text)` : ''} · ${num(since.newRed)} new red · ${num(since.stillRed)} still red`

/** Every pass with its time and counts, newest first. The bar of the red steps is to scale
 *  between the passes, so it shows progress and regress.
 * @param {PassRow[]} passes */
function passesHTML(passes) {
  if (passes.length < 2) return ''
  const most = Math.max(1, ...passes.map((p) => p.counts.fail))
  return `${h4('Passes')}${table(
    [
      { h: 'Pass' },
      { h: 'Started', w: 'wide' },
      { h: 'Time used', w: 'wide' },
      { h: 'Passed' },
      { h: 'Red' },
      { h: 'Not run' },
      { h: 'Since the pass before', w: 'wide' },
    ],
    [...passes].reverse().map((p) => ({
      cells: [
        `${dot(p.state)}${p.n}`,
        when(p.startedAt),
        p.endedAt ? dur(Date.parse(p.endedAt) - Date.parse(p.startedAt)) : p.state === 'run' ? 'running' : 'stopped',
        num(p.counts.pass),
        `<span class="ho-redn">${num(p.counts.fail)}</span><i class="ho-redbar" style="width:${Math.round((60 * p.counts.fail) / most)}px"></i>`,
        num(p.counts['not-run']),
        `<span class="ho-since">${p.since ? sinceText(p.since) : 'first pass'}</span>`,
      ],
    })),
    'No pass yet.',
  )}`
}

/** `ctx.heldout`: the index /api/plan/heldout sent, null when no final run started, undefined
 *  while it loads.
 * @param {RunView} map
 * @param {import('../src/run-view.ts').StepDetail} detail
 * @param {HeldoutUi} ui
 * @param {HeldoutCtx} ctx */
export function heldoutSection(map, detail, ui, ctx) {
  const index = ctx.heldout
  const passes = detail.passes ?? []
  if (!index)
    return {
      banner: index === undefined ? 'Loading…' : 'No final held-out run has started',
      sub: index === undefined ? '' : 'The final run starts when no ticket is left to build.',
      main: '',
    }
  const steps = index.steps
  const c = tally(steps)
  const ran = c.pass + c.fail + c['not-run']
  // With nothing red or running, a list of that filter is empty: all steps say more.
  const f = ui.filter?.ho ?? (c.fail || c.running ? 'attention' : 'all')
  const passed = (/** @type {EvidenceStep} */ s) => index.history?.[s.id]?.at(-1)
  const compared = passes.length > 1
  const changed = (/** @type {string} */ change) => (/** @type {EvidenceStep} */ s) => passed(s)?.change === change
  const match = /** @type {(s: EvidenceStep) => boolean} */ (
    f === 'new' ? changed('new-red') : f === 'fixed' ? changed('fixed') : (MATCH[f] ?? MATCH.all)
  )
  const list = steps
    .filter(ui.hoTicket ? (s) => s.ticket === ui.hoTicket : match)
    .sort((a, b) => Number(b.state === 'running') - Number(a.state === 'running'))
  const n = passes.length
  const rows = list
    .map((s) => {
      const p = passed(s)
      return `<button type="button" class="ho-row${`h${s.id}` === ui.item ? ' on' : ''}" data-item="h${esc(s.id)}"><i class="ho-dot ${s.state}"></i><span class="ho-id">${esc(s.id)}</span><span class="ho-title">${esc(s.title)}</span><span class="ho-state ${s.state}">${p?.change ? CHANGE[p.change] : STEP_WORD[s.state]}${p?.rewritten ? ' <span class="ho-newtext">new text</span>' : ''}</span></button>`
    })
    .join('')
  const last = passes.at(-1)
  const stopped = !index.endedAt && last?.state === 'fail'
  return {
    banner: `${n ? `Pass ${n}: ` : ''}${num(ran)} of ${many(steps.length, 'step')} ran, ${num(c.fail)} red`,
    sub: `${num(c.pass)} passed · ${num(c.running)} running · ${num(c.waiting)} waiting · ${num(c['not-run'])} not run${stopped ? ' · the pass stopped before its end' : ''}`,
    since: index.endedAt ? `ended ${when(index.endedAt)}` : `${stopped ? 'started' : 'since'} ${when(index.startedAt)}`,
    main: `${bar(c, steps.length)}${passesHTML(passes)}<div class="hosplit"><div class="holeft">${chips(
      'ho',
      [
        ['attention', 'Red and running', steps.filter((x) => x.state === 'fail' || x.state === 'running').length],
        ['fail', 'Red', c.fail],
        ...(compared
          ? /** @type {[string, string, number][]} */ ([
              ['new', 'New red', steps.filter(changed('new-red')).length],
              ['fixed', 'Fixed', steps.filter(changed('fixed')).length],
            ])
          : []),
        ['not-run', 'Not run', c['not-run']],
        ['all', 'All', steps.length],
      ],
      f,
    )}${ui.hoTicket ? `<div class="ho-sub">${ctx.tref(ui.hoTicket)} only · <button type="button" class="td-tref" data-ho-ticket="">show all</button></div>` : ''}<div class="ho-list">${rows || '<p class="dim">No step matches this filter.</p>'}</div></div><div class="horight">${h4(`All ${many(steps.length, 'step')}, grouped by ticket`)}<p class="hokey">${/** @type {StepState[]} */ (['pass', 'fail', 'running', 'waiting', 'not-run']).map((k) => `<span><i class="ho-dot ${k}"></i>${STEP_WORD[k]}</span>`).join('')}${
      compared
        ? '<span><i class="ho-dot fail chg-new-red"></i>ring: new red</span><span><i class="ho-dot pass chg-fixed"></i>ring: fixed</span>'
        : ''
    }</p><div class="ho-grid">${matrix(steps, ui, passed)}</div></div></div>`,
    view: (/** @type {string} */ item) => {
      const s = item.startsWith('h') && steps.find((x) => x.id === item.slice(1))
      return s ? stepView(map, index, s, ctx, n) : null
    },
  }
}
