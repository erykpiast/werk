// The map of a run: its stages as columns, their steps as boxes, the follow-up loop under them;
// its closed form, one line; and what runs now and what waits for a person. See #ui-board. Pure:
// every function takes its data and returns HTML. run-wires.js draws the lines after layout.

import { banner, dot, dur, factCells, ico, money, num, sec, stepLink, table, when, WORD } from './run-format.js'
import { esc } from './ticket-view.js'

/**
 * @typedef {import('../src/run-view.ts').RunView} RunView
 * @typedef {import('../src/run-view.ts').StepId} StepId
 * @typedef {import('../src/run-view.ts').Item} Item
 */

/** @type {Record<string, string>} */
const SECOND = {
  'build.overseer': 'runs beside',
  'build.merge': 'one at a time',
  'build.full': 'on the main line',
  'build.monitor': 'slow, flaky, hung',
}

/** The second line of a box, where the step needs one.
 * @param {RunView} map
 * @param {StepId} id */
function second(map, id) {
  if (id !== 'build.tickets') return SECOND[id]
  const parked = map.waits.filter((w) => w.ticket).length
  return parked ? `${num(parked)} parked` : ''
}

/**
 * @param {RunView} map
 * @param {StepId} id
 * @param {string | null | undefined} at
 */
function boxHTML(map, id, at, extra = '') {
  const s = map.steps[id]
  const two = second(map, id)
  const off = s.state === 'idle' || s.state === 'new' || s.state === 'none'
  return `<button type="button" class="mbox s-${s.state}${off ? ' dashed' : ''}${at === id ? ' sel' : ''}${two ? ' two' : ''} ${extra}" data-nav="${id}" data-node="${id}" title="${esc(`${s.name} (${s.kind}): ${WORD[s.state]}. ${s.about}`)}">${ico(s.state)}<span class="nm">${esc(s.name)}${two ? `<small>${esc(two)}</small>` : ''}</span>${
    s.state === 'new' ? '<span class="newtag">not built</span>' : `<span class="tm">${esc(s.short)}</span>`
  }</button>`
}

/** Every stage id the map draws has a stage.
 * @param {RunView} map
 * @param {string} id */
const stageOf = (map, id) => /** @type {RunView['stages'][number]} */ (map.stages.find((g) => g.id === id))

/**
 * @param {RunView} map
 * @param {string} id
 * @param {string | null | undefined} at
 * @param {string} body
 */
function stageHTML(map, id, at, body) {
  const g = stageOf(map, id)
  const cost = g.facts.cost === undefined ? '' : ` · ${money(g.facts.cost)}`
  return `<section class="stg${at === id ? ' sel' : ''}${g.state === 'run' ? ' is-live' : ''}" data-stg="${id}"><button type="button" class="sh" data-nav="${id}" title="${esc(`${g.name}: ${WORD[g.state]}. ${g.about}`)}">${ico(g.state)}<span><b>${esc(g.name)}</b><small>${esc(g.note)}${cost}</small></span></button>${body}</section>`
}

/** The share of the held-out steps that passed, failed and run, as a thin bar.
 * @param {import('../src/run-view.ts').PassRow | undefined} row */
export function progressHTML(row, cls = 'pbar') {
  if (!row?.total) return ''
  return `<span class="${cls}">${['pass', 'fail', 'running', 'not-run']
    .map((k) => `<i class="${k}" style="width:${((row.counts[/** @type {keyof typeof row.counts} */ (k)] ?? 0) / row.total) * 100}%"></i>`)
    .join('')}</span>`
}

/** The whole map. `at`: the open stage or step.
 * @param {RunView} map
 * @param {string | null} [at] */
export function mapHTML(map, at) {
  const col = (/** @type {StepId[]} */ ids) => `<div class="mcol">${ids.map((i) => boxHTML(map, i, at)).join('')}</div>`
  const loop = stageOf(map, 'loop')
  return `<div class="runmap" role="group" aria-label="The steps of run ${esc(map.run)}">
    <svg class="wires" aria-hidden="true"></svg>
    ${stageHTML(map, 'plan', at, col(['plan.spec', 'plan.outline', 'plan.bodies', 'plan.review', 'plan.checks', 'plan.cards', 'plan.g1']))}
    ${stageHTML(
      map,
      'build',
      at,
      `<div class="bgrid">${boxHTML(map, 'build.tickets', at, 'g-t')}${boxHTML(map, 'build.overseer', at, 'g-o')}${boxHTML(map, 'build.merge', at, 'g-m')}${boxHTML(map, 'build.full', at, 'g-f')}${boxHTML(map, 'build.monitor', at, 'g-n')}</div>`,
    )}
    ${stageHTML(map, 'val', at, col(['val.freshen', 'val.bind', 'val.run', 'val.rebind']))}
    ${stageHTML(map, 'judge', at, col(['judge.judge', 'judge.causes']))}
    ${stageHTML(map, 'end', at, col(['end.collect', 'end.review', 'end.digest']))}
    ${stageHTML(map, 'gates', at, col(['end.g2', 'end.g3']))}
    <section class="loop${at === 'loop' ? ' sel' : ''}" data-stg="loop"><button type="button" class="lh" data-nav="loop" title="${esc(loop.about)}">${ico(loop.state)}<b>${esc(loop.name)}</b><small>${esc(loop.note)}</small></button><div class="lrow">${/** @type {StepId[]} */ (['loop.final', 'loop.redmain', 'loop.flaky', 'loop.slow', 'loop.gap', 'loop.diagnose', 'loop.person']).map((i) => boxHTML(map, i, at)).join('')}</div></section>
  </div>`
}

/** The stage a stage or step id belongs to.
 * @param {RunView} map
 * @param {string | null | undefined} at */
export const stageId = (map, at) => map.stages.find((g) => g.id === at)?.id ?? (at?.startsWith('loop') ? 'loop' : stageIdOfStep(at))

/** @type {Record<string, string>} */
const STEP_STAGE = { 'end.g2': 'gates', 'end.g3': 'gates' }
const stageIdOfStep = (/** @type {string | null | undefined} */ at) => STEP_STAGE[at ?? ''] ?? at?.split('.')[0]

/** The closed map as the parts of a teaser line: each stage with its state.
 * @param {RunView} map
 * @param {string | null} [at] */
export function mapParts(map, at) {
  const on = stageId(map, at)
  return ['plan', 'build', 'val', 'judge', 'loop', 'end', 'gates']
    .map((id) => {
      const g = stageOf(map, id)
      return `<em class="${on === id ? 'on' : ''}">${dot(g.state)}${esc(g.name)}</em>`
    })
    .join('')
}

/** The page with no drawer: what runs, what waits for a person, and the run by stage.
 * @param {RunView} map */
export function nowHTML(map) {
  const row = (/** @type {Item} */ x) =>
    `<button type="button" class="nrow" ${x.ticket ? `data-ticket="${esc(x.ticket)}"` : `data-nav="${x.step}"`}>${ico(x.state)}<span><b>${esc(x.title)}</b><small>${esc(x.sub)}</small></span><i>›</i></button>`
  const stages = map.stages.map((g) => ({
    attr: `data-nav="${g.id}"`,
    cells: [
      `<b>${esc(g.name)}</b>`,
      `${dot(g.state)}${WORD[g.state]}`,
      g.facts.start ? when(g.facts.start) : '',
      g.facts.ms === undefined ? '' : dur(g.facts.ms),
      g.facts.sessions ? num(g.facts.sessions) : '',
      g.facts.cost === undefined ? '' : money(g.facts.cost),
    ],
  }))
  return `<div class="runnow">
    <div class="nbox"><h3>Runs now</h3>${map.now.length ? map.now.map(row).join('') : '<p class="dim">Nothing runs.</p>'}</div>
    <div class="nbox"><h3>Waits for you</h3>${map.waits.length ? map.waits.map(row).join('') : '<p class="dim">Nothing waits for you.</p>'}</div>
    <div class="nbox wide"><h3>Run ${esc(map.run)} by stage · ${money(map.cost)} in ${num(map.sessions)} session${map.sessions === 1 ? '' : 's'}</h3>${table([{ h: 'Stage' }, { h: 'State' }, { h: 'Started', w: 'wide' }, { h: 'Time used' }, { h: 'Sessions' }, { h: 'Cost' }], stages)}</div>
  </div>`
}

/** The overview of one stage: its steps as one table.
 * @param {RunView} map
 * @param {string} id */
export function stageSection(map, id) {
  const g = stageOf(map, id)
  const steps = stageSteps(map, id)
  const rows = steps.map((s) => ({
    attr: `data-nav="${s.id}"`,
    cells: [
      `<b>${esc(s.name)}</b>`,
      s.kind,
      `${dot(s.state)}${WORD[s.state]}`,
      esc(s.result),
      s.facts.start ? when(s.facts.start) : '',
      s.facts.ms === undefined ? '' : dur(s.facts.ms),
      s.facts.sessions ? num(s.facts.sessions) : '',
      s.facts.cost === undefined ? '' : money(s.facts.cost),
    ],
  }))
  return {
    name: g.name,
    state: g.state,
    rail:
      sec('About', `<p>${esc(g.about)}</p>`) +
      sec('Steps', `<ul class="steplinks">${steps.map((s) => `<li>${dot(s.state)}${stepLink(s.id, esc(s.name))}</li>`).join('')}</ul>`),
    banner: banner(g.state, `${esc(g.name)}: ${WORD[g.state]}`, esc(g.note)),
    stats: factCells(g.facts, steps.some((s) => s.kind === 'agent') ? 'agent' : 'program', { running: g.state === 'run' }),
    main: table(
      [
        { h: 'Step' },
        { h: 'Kind', w: 'wide' },
        { h: 'State' },
        { h: 'Result' },
        { h: 'Started', w: 'wide' },
        { h: 'Time used' },
        { h: 'Sessions', w: 'wide' },
        { h: 'Cost' },
      ],
      rows,
    ),
  }
}

/** The steps of a stage, in the order the map draws them.
 * @param {RunView} map
 * @param {string} id */
export function stageSteps(map, id) {
  const all = Object.values(map.steps)
  if (id === 'gates') return all.filter((s) => s.id === 'end.g2' || s.id === 'end.g3')
  return all.filter((s) => s.id.startsWith(`${id}.`) && !(id === 'end' && s.id.startsWith('end.g')))
}
