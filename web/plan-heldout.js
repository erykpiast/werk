// The Held-out tab of the plan drawer: the newest final held-out run, a tile per ticket with a
// dot per step, then the chosen ticket's steps and the chosen step's output. See
// #ui-board-plan-heldout and #val-heldout-evidence.

import { holdScroll } from './keep-scroll.js'
import { esc } from './ticket-view.js'

const STATE_LABEL = { waiting: 'waiting', running: 'running', pass: 'passed', fail: 'red', 'not-run': 'not run' }
/** The last lines of a step's output the pane shows; the whole output is one click away. */
const TAIL_LINES = 120
const IMAGE = /\.(png|jpe?g|gif|webp)$/i

let run = null
let index = null
/** @type {string | null} */
let ticket = null // the chosen ticket tile
let step = null // the chosen step id
let output = { key: null, text: '' }
/** @type {string | null} */
let painted = null // the run, ticket and step the pane shows
let seq = 0

const fileHref = (name) =>
  `/api/plan/heldout-file?run=${encodeURIComponent(run)}&label=${encodeURIComponent(index.label)}&step=${encodeURIComponent(step)}&name=${encodeURIComponent(name)}`

/** How many steps are red, for the tab's label; undefined before the run's index is read. */
export const heldoutRed = (forRun) => (index && run === forRun ? index.steps.filter((s) => s.state === 'fail').length : undefined)

/** Read the run's index again and redraw `box`. The pane keeps the chosen ticket and step. */
export async function loadHeldout(forRun, box, onRead) {
  const n = ++seq
  if (run !== forRun) {
    run = forRun
    index = null
    ticket = null
    step = null
  }
  let next = null
  try {
    next = (await (await fetch(`/api/plan/heldout?run=${encodeURIComponent(forRun)}`)).json()).heldout ?? null
  } catch {}
  if (n !== seq || run !== forRun) return
  index = next
  if (index && !ticket) ticket = firstRedTicket(index) ?? index.steps[0]?.ticket ?? null
  paint(box)
  onRead?.()
}

/** True while the run's index says it has not ended, so the drawer reads it again. */
export const heldoutLive = () => !!index && !index.endedAt

/** A click inside the pane: a tile picks a ticket, a row picks a step. True when handled. */
export function heldoutClick(target, box) {
  const tile = target.closest('[data-ho-ticket]')
  if (tile) {
    ticket = tile.dataset.hoTicket
    step = null
    paint(box)
    return true
  }
  const row = target.closest('[data-ho-step]')
  if (row) {
    step = row.dataset.hoStep
    paint(box)
    return true
  }
  return false
}

function firstRedTicket(ix) {
  return ix.steps.find((s) => s.state === 'fail')?.ticket
}

function paint(box) {
  if (!box) return
  if (!index) {
    box.innerHTML = '<p class="dim">No final held-out run has started for this plan.</p>'
    return
  }
  const steps = index.steps
  const count = (st) => steps.filter((s) => s.state === st).length
  const ended = steps.filter((s) => s.state !== 'waiting' && s.state !== 'running').length
  const pct = (n) => (steps.length ? (100 * n) / steps.length : 0)
  const tickets = [...new Set(steps.map((s) => s.ticket))]
  const tiles = tickets
    .map((t) => {
      const mine = steps.filter((s) => s.ticket === t)
      const red = mine.filter((s) => s.state === 'fail').length
      return `<button type="button" class="ho-tile${t === ticket ? ' on' : ''}" data-ho-ticket="${esc(t)}" title="${esc(t)}">
        <span class="ho-tid">${esc(t.split('/').pop())}</span>${red ? `<span class="ho-red">${red}×</span>` : ''}
        <span class="ho-dots">${mine.map((s) => `<i class="ho-dot ${esc(s.state)}" title="${esc(`${s.id} ${STATE_LABEL[s.state]}`)}"></i>`).join('')}</span>
      </button>`
    })
    .join('')
  const mine = steps.filter((s) => s.ticket === ticket)
  if (!step || !mine.some((s) => s.id === step)) step = (mine.find((s) => s.state === 'fail') ?? mine[0])?.id ?? null
  const rows = mine
    .map(
      (s) => `<button type="button" class="ho-row${s.id === step ? ' on' : ''}" data-ho-step="${esc(s.id)}">
        <i class="ho-dot ${esc(s.state)}"></i><span class="ho-id">${esc(s.id)}</span><span class="ho-title">${esc(s.title)}</span>
        <span class="ho-state ${esc(s.state)}">${STATE_LABEL[s.state]}</span></button>`,
    )
    .join('')
  // The same step keeps every place; another step or ticket starts at the top of its output.
  // The drawer makes a new pane on each redraw, so the pane cannot say what it showed.
  const shown = `${run} ${ticket} ${step}`
  const restore = holdScroll(box, painted === shown ? undefined : ['.ho-grid'])
  painted = shown
  box.innerHTML = `
    <div class="ho-head">
      <span><b class="${count('fail') ? 'ho-redtxt' : ''}">${count('fail')} red</b> · ${count('pass')} passed · ${count('not-run')} not run · ${ended} of ${steps.length} ended${count('running') ? ` · ${count('running')} running` : ''}</span>
      <span class="dim">${esc(index.label)} · ${index.endedAt ? `ended ${esc(clockOf(index.endedAt))}` : `<span class="pulse"></span> running since ${esc(clockOf(index.startedAt))}`}</span>
    </div>
    <div class="ho-bar"><i class="pass" style="width:${pct(count('pass'))}%"></i><i class="fail" style="width:${pct(count('fail'))}%"></i><i class="not-run" style="width:${pct(count('not-run'))}%"></i><i class="running" style="width:${pct(count('running'))}%"></i></div>
    <div class="ho-grid">${tiles}</div>
    <div class="ho-split">
      <div class="ho-list"><div class="ho-sub">${esc(ticket ?? '')}</div>${rows}</div>
      <div class="ho-detail">${detailHTML(mine.find((s) => s.id === step))}</div>
    </div>`
  restore()
  const s = mine.find((x) => x.id === step)
  if (s?.files.includes('output.txt')) loadOutput(s, box)
}

function detailHTML(s) {
  if (!s) return '<p class="dim">No step chosen.</p>'
  const files = s.files.filter((f) => f !== 'output.txt')
  const images = files.filter((f) => IMAGE.test(f))
  const others = files.filter((f) => !IMAGE.test(f))
  const key = `${index.label}/${s.id}/${s.files.length}/${s.state}`
  return `
    <div class="ho-dhead"><span class="ho-id">${esc(s.id)}</span> <b>${esc(s.title)}</b> <span class="ho-state ${esc(s.state)}">${STATE_LABEL[s.state]}</span>${s.ms !== undefined ? ` <span class="dim">${(s.ms / 1000).toFixed(1)} s</span>` : ''}</div>
    <h5>Scenario</h5><pre class="ho-pre">${esc(s.text)}</pre>
    <h5>Output${s.files.includes('output.txt') ? ` <a href="${esc(fileHref('output.txt'))}" target="_blank" rel="noopener">whole output</a>` : ''}</h5>
    <pre class="ho-pre ho-out" data-ho-out="${esc(key)}">${s.files.includes('output.txt') ? (output.key === key ? esc(output.text) : 'loading…') : s.state === 'waiting' || s.state === 'running' ? 'The test has not ended.' : 'No output was kept.'}</pre>
    ${images.length ? `<h5>Screenshots</h5><div class="ho-shots">${images.map((f) => `<a href="${esc(fileHref(f))}" target="_blank" rel="noopener"><img src="${esc(fileHref(f))}" alt="${esc(f)}" loading="lazy"><span>${esc(f)}</span></a>`).join('')}</div>` : ''}
    ${others.length ? `<h5>Files</h5><ul class="ho-files">${others.map((f) => `<li><a href="${esc(fileHref(f))}" target="_blank" rel="noopener">${esc(f)}</a></li>`).join('')}</ul>` : ''}`
}

async function loadOutput(s, box) {
  const key = `${index.label}/${s.id}/${s.files.length}/${s.state}`
  if (output.key === key) return
  let text = ''
  try {
    text = await (await fetch(fileHref('output.txt'))).text()
  } catch {
    text = 'The output could not be read.'
  }
  const lines = text.split('\n')
  output = {
    key,
    text: lines.length > TAIL_LINES ? `… ${lines.length - TAIL_LINES} earlier lines\n${lines.slice(-TAIL_LINES).join('\n')}` : text,
  }
  const pre = box.querySelector(`[data-ho-out="${CSS.escape(key)}"]`)
  if (pre) pre.textContent = output.text
}

function clockOf(at) {
  const d = new Date(at)
  return Number.isNaN(d.getTime()) ? at : d.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}
