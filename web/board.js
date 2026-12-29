// The board view: the map of a run, a bottom drawer for each stage and step, and the tickets
// with their drawer. See #ui-board, #ui-board-columns, #ui-board-control.
//
// The page only reads and asks. Every column change goes through a POST the server checks
// against board.ts's rules, and the page redraws from the `board` push that follows — so a
// refused drag never leaves a card where the server does not have it.
//
// What is open lives in the address (#ui-board-address): the ticket in the path, the run, the
// step, the row and the sizes in the query (drawer.js).

import { cardHref, cardOfHref, md } from './md.js'
import { BASE } from './project.js'
import {
  bannerHTML,
  boxDefault,
  buildHTML,
  decisionsHTML,
  defaultSel,
  esc,
  isParked,
  keepSel,
  miniHTML,
  reportHTML,
  reportOf,
  rowsOf,
  stateOfTicket,
} from './ticket-view.js'
import { drawLines } from './ticket-lines.js'
import { splitDigest } from './plan-digest.js'
import { holdScroll } from './keep-scroll.js'
import { closed, closeLevel, headHTML, innermost, isBig, openAt, readAddress, splitHTML, teaserHTML, writeAddress } from './drawer.js'
import { badge, banner as bannerOf, factCells, num, sec } from './run-format.js'
import { mapHTML, mapParts, nowHTML, stageSection } from './run-map.js'
import { drawWires } from './run-wires.js'
import { sessionView } from './run-session-view.js'
import { boxSessions, boxSessionsHTML, defaultTab, planLogHTML, stepSection, ticketSessionsHTML, ticketTabsHTML } from './run-sections.js'
import { outputKey, tail } from './run-heldout.js'

/**
 * @typedef {import('../src/board.ts').Ticket & { live: boolean, canTrigger: boolean, canArchive: boolean,
 *   text: { body?: string, cites?: string[], touches?: string[], stories?: string[] } | null }} BoardTicket
 * @typedef {{ seq: number, runs: Record<string, any>, columns: Record<string, string[]>,
 *   tickets: BoardTicket[], plans?: any[] }} BoardData
 * @typedef {{ root: HTMLElement, drawer: HTMLElement, md: (text: string, knows: any) => string,
 *   knows: (id: string) => boolean, openCard: (id: any) => void, titleOf: (id: string) => string | undefined,
 *   onSelect?: (ticket: string | null, search: string, options: { replace: boolean }) => void,
 *   onMissing?: () => void,
 *   decisionsOf?: (ticket: BoardTicket) => { cards: Array<{ id: string, proposed: boolean }>, followed: string[] } | undefined
 * }} BoardOptions
 * @typedef {import('./drawer.js').State} State
 * @typedef {import('../src/run-view.ts').RunView} RunView
 * @typedef {{ text: string, at?: string }} LogLine
 */

const COLUMNS = ['blocked', 'ready', 'building', 'merging', 'done']
const MAX_LOG_LINES = 500
const STAGE_IDS = ['plan', 'build', 'val', 'judge', 'loop', 'end', 'gates']

let opts = /** @type {BoardOptions} */ (/** @type {unknown} */ (null)) // set by initBoard
let data = /** @type {BoardData | null} */ (null) // the last /api/board
/** The board read last, where a caller only runs after a read. */
const held = () => /** @type {BoardData} */ (data)
/** A ticket the address named before the board was read (#ui-board-address). */
let wanted = /** @type {string | null} */ (null)
/** @type {Map<string, BoardTicket>} */
let byId = new Map()
let selected = /** @type {string | null} */ (null)
let plansByRun = new Map()
/** What is open: the run, the stage or step, the row, the session, the tab and the sizes. */
let ui = closed()
/** A drawer to open when the board view shows (#ui-board-plan, from the map's marker). */
let pending = /** @type {State | null} */ (null)
/** The chips a person picked, and the ticket the held-out list shows alone. */
/** @type {Record<string, string>} */
let filter = {}
let hoTicket = ''
/** What the run routes sent, by request. An entry stays until a newer answer replaces it. */
/** @type {Map<string, any>} */
let cache = new Map()
/** The HTML each part holds now: a redraw with the same HTML leaves the part as it is. */
let painted = { root: '', drawer: '' }
/** What the drawer shows: a redraw keeps the scroll of the same thing only. */
let drawn = /** @type {{ at: string | null, item: string | null }} */ ({ at: null, item: null })
let mounted = false
let drag = /** @type {{ id: string, from: string | undefined } | null} */ (null)
/** @type {LogLine[]} */
let logLines = []
/** @type {string | null} */
let logFor = null // the ticket id whose log is in logLines
/** @type {string | null} */
let logSrc = null // and the session log file they came from
let logOffset = 0 // the byte of that file the preview holds up to (#ui-board's live preview)
let logPending = /** @type {Array<Parameters<typeof onTicketLog>[0]> | null} */ (null) // `ticket-log` pushes that came while the backfill was in flight
let msgTimer = /** @type {ReturnType<typeof setTimeout> | undefined} */ (undefined)
// The open ticket's passes (#ui-board-pipeline): what /api/ticket/pipeline sent, which box is
// open, and the output of the checks a person opened.
let pipe = /** @type {any} */ (null)
let pipeFor = /** @type {string | null} */ (null)
let pipeSeq = 0
let pipeStamp = /** @type {number | null} */ (null) // the board seq the pipeline was read at: a ticket that is not building is read again only when the board changed
/** The tab a ticket opened on, once its passes are read: new data does not move a person. */
let autoTab = /** @type {{ id: string, tab: string } | null} */ (null)
/** @type {{ sel: { p: number, k: string } | null }} */
let view = { sel: null }
let outputs = new Map()
// #ui-board-report: the open ticket's reports, by folder: what /api/ticket/report sent, or 'error'.
let reports = new Map()

const store = globalThis.localStorage
let railOff = store?.getItem('werk-drawer-side') === 'off'
let logBig = store?.getItem('werk-drawer-log') === 'big'

const height = () => globalThis.innerHeight || 1200
const frame = (/** @type {() => void} */ fn) => (globalThis.requestAnimationFrame ? globalThis.requestAnimationFrame(fn) : fn())

/** @param {BoardOptions} o */
export function initBoard(o) {
  opts = o
  painted = { root: '', drawer: '' }
  cache = new Map()
  for (const part of [opts.root, opts.drawer]) {
    part.addEventListener('click', onClick)
    part.addEventListener('keydown', onRowKey)
    // The columns are in the root with no run, and in the Tickets drawer with one.
    part.addEventListener('dragstart', onDragStart)
    part.addEventListener('dragend', onDragEnd)
    part.addEventListener('dragover', onDragOver)
    part.addEventListener('dragleave', onDragLeave)
    part.addEventListener('drop', onDrop)
  }
  document.addEventListener('keydown', onEscape)
  globalThis.addEventListener?.('resize', () => {
    if (mounted && data) render()
  })
}

/** Escape closes the innermost drawer. */
/** @param {KeyboardEvent} e */
function onEscape(e) {
  if (!mounted || e.key !== 'Escape' || document.activeElement?.matches('input, textarea')) return
  const level = innermost(ui, selected)
  if (level) close(level)
}

/** A row of a table opens with the keyboard too. */
/** @param {any} e */
function onRowKey(e) {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('tr[tabindex]')) {
    e.preventDefault()
    e.target.click()
  }
}

export function mountBoard() {
  mounted = true
  return refreshBoard()
}

export function unmountBoard() {
  mounted = false
}

/** The `board` push: board.jsonl or a ticket file changed. */
export async function refreshBoard() {
  if (!mounted) return
  try {
    data = await (await fetch('/api/board')).json()
  } catch {
    return
  }
  const read = held()
  byId = new Map(read.tickets.map((t) => [t.id, t]))
  plansByRun = new Map((read.plans ?? []).map((p) => [p.run, p]))
  if (selected && !byId.has(selected)) selected = null
  render()
  if (wanted) {
    const id = wanted
    wanted = null
    showTicket(id, writeAddress(ui))
    return
  }
  loadRun()
  loadTicket()
}

/**
 * #ui-board-address: the path names the open ticket, or none, and `search` the rest of what is
 * open. A ticket the board does not hold opens the board with a message, and `onMissing` drops
 * it from the address.
 */
/** @param {string | null | undefined} id */
export function showTicket(id, search = globalThis.location?.search ?? '') {
  if (pending) {
    const next = pending
    pending = null
    go(next, null, true)
    return
  }
  const next = readAddress(search)
  if (id && !data) {
    ui = next
    wanted = id
    return
  }
  if (id && !byId.has(id)) {
    say(`Ticket ${id} is not on the board.`)
    opts.onMissing?.()
    return
  }
  apply(next, id ?? null)
}

/** The state the address holds now: draw it and read what it needs. */
/**
 * @param {State} next
 * @param {string | null} id
 */
function apply(next, id) {
  const before = { at: openStep(), item: ui.item, sess: ui.sess, ticket: selected }
  if (id !== selected) {
    if (id !== pipeFor) resetPipe()
    if (id !== logFor) dropLog()
    autoTab = null
  }
  if (next.at !== ui.at) {
    filter = {}
    hoTicket = ''
  }
  ui = next
  selected = id
  if (!mounted || !data) return
  render()
  loadRun()
  loadTicket()
  const opened = (selected && selected !== before.ticket) || (openStep() && openStep() !== before.at)
  if (opened) {
    // A ticket grows while it loads, so 'nearest' would stop at its end. Its drawer goes to the
    // top, with the short board above the ticket.
    opts.drawer.scrollIntoView?.({ block: selected ? 'start' : 'nearest', behavior: 'smooth' })
  }
}

/** A person opened, closed or sized something: the address follows, and the address opens it.
 *  `replace`: not a new place in the history. */
/**
 * @param {State} next
 * @param {string | null} [ticket]
 */
function go(next, ticket = selected, replace = false) {
  if (opts.onSelect) opts.onSelect(ticket, writeAddress(next), { replace })
  else apply(next, ticket)
}

/** Close the drawer of one level, with every drawer inside it. */
/** @param {number} level */
function close(level) {
  const next = closeLevel({ ...ui, at: openStep() }, level)
  go(next, level === 3 ? selected : null)
}

/** The decision log changed: the open ticket's Decisions section reads it. */
export function redrawDrawer() {
  if (mounted && data) render()
}

/** Open the plan of a run, from the map's marker (#ui-board-plan). The board view shows next,
 *  and takes it up. */
/** @param {string} run */
export function openPlan(run) {
  pending = { ...closed(), run, at: 'plan' }
}

/** The `plan-log` push: a live plan's log grew. The open plan drawer reads it again. */
/** @param {{ run: string }} push */
export function onPlanLog({ run }) {
  if (mounted && currentRun() === run && /^(plan|end\.)/.test(openStep() ?? '')) loadRun()
}

/**
 * The `ticket-log` push: new lines from a building ticket's live session, each with the byte
 * offset it ends at. A line at or below what the preview holds is a double and is dropped. A
 * batch that starts past it is a gap, and a truncated file starts over: both fetch the log
 * again. A push that comes while that fetch is in flight waits for it.
 */
/** @param {{ id: string, from?: number, reset?: boolean, lines?: Array<{ text: string, end: number, at?: string }> }} msg */
export function onTicketLog(msg) {
  const { id } = msg
  if (!mounted || id !== selected || logFor !== id) return
  if (logPending) {
    logPending.push(msg)
    return
  }
  const take = takeLogPush(logOffset, msg)
  if (take.reload) {
    loadLog(id, logSrc)
    return
  }
  if (!take.lines.length) return
  logOffset = take.offset
  const lines = take.lines
  logLines.push(...lines)
  if (logLines.length > MAX_LOG_LINES) logLines = logLines.slice(-MAX_LOG_LINES)
  const box = opts.drawer.querySelector('.tv-logsect .td-log')
  if (!box) return
  const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 40
  box.querySelector('.tl.dim')?.remove()
  box.insertAdjacentHTML('beforeend', lines.map(logLineHTML).join(''))
  while (box.childElementCount > MAX_LOG_LINES) box.firstElementChild?.remove()
  if (atBottom) box.scrollTop = box.scrollHeight
}

/**
 * What a `ticket-log` push adds to a preview that holds its log up to byte `offset`. Pure.
 * `{ reload: true }` for a gap (the batch starts past `offset`) or a truncated file; else the
 * lines past `offset`, in order, and the new offset.
 * @param {number} offset
 * @param {{ from?: number, reset?: boolean, lines?: Array<{ text: string, end: number, at?: string }> }} push
 * @returns {{ reload: boolean, lines: Array<{ text: string, at?: string }>, offset: number }}
 */
export function takeLogPush(offset, { from = 0, reset = false, lines = [] }) {
  if (reset || from > offset) return { reload: true, lines: [], offset }
  const fresh = lines.filter((l) => l.end > offset)
  return {
    reload: false,
    lines: fresh.map(({ text, at }) => (at ? { text, at } : { text })),
    offset: fresh.length ? fresh[fresh.length - 1].end : offset,
  }
}

/** "4s", "12m 04s", "3h 07m": how long since an ISO time. Pure.
 * @param {string} since */
export function elapsed(since, now = Date.now()) {
  const s = Math.max(0, Math.floor((now - Date.parse(since)) / 1000))
  const pad = (/** @type {number} */ n) => String(n).padStart(2, '0')
  if (s < 60) return `${s}s`
  if (s < 3600) return `${Math.floor(s / 60)}m ${pad(s % 60)}s`
  if (s < 86400) return `${Math.floor(s / 3600)}h ${pad(Math.floor(s / 60) % 60)}m`
  return `${Math.floor(s / 86400)}d ${Math.floor(s / 3600) % 24}h`
}

/** Every counter in the drawer counts up once a second, with no redraw. Not in a test. */
if (typeof document !== 'undefined') {
  setInterval(() => {
    if (!mounted || !opts) return
    for (const x of opts.drawer.querySelectorAll('[data-since]')) x.textContent = elapsed(x.getAttribute('data-since') ?? '')
  }, 1000)
  // #ui-board: a builder that died writes nothing to the board log, so no push
  // comes for it. A slow read makes its dot stop.
  setInterval(() => {
    if (mounted) refreshBoard()
  }, 5000)
}

// ---------- reads ----------

/** The run the map shows: the open ticket's, else the one in the address, else the newest. */
function currentRun() {
  const open = selected ? byId.get(selected) : undefined
  if (open) return open.run
  return ui.run ?? data?.plans?.[0]?.run ?? data?.tickets?.[0]?.run ?? null
}

/** The stage or step the bottom drawer shows. An open ticket is under the Tickets step. */
const openStep = () => (selected ? 'build.tickets' : ui.at)

/** @returns {RunView | null | undefined} */
const mapOf = (/** @type {string} */ run) => cache.get(`map ${run}`)

/** Read one answer of a route and draw again. `null`: the server has none. */
/**
 * @param {string} key
 * @param {string} url
 * @param {(r: Response) => Promise<unknown>} [read]
 */
async function get(key, url, read = (r) => r.json()) {
  let out = null
  try {
    const r = await fetch(url)
    if (r.ok) out = await read(r)
  } catch {}
  if (!mounted) return
  cache.set(key, out)
  render()
}

/** Everything the open drawer needs from the run routes. Each answer draws by itself. */
function loadRun() {
  const run = currentRun()
  if (!run) return
  const q = encodeURIComponent(run)
  const at = openStep()
  get(`map ${run}`, `/api/run/map?run=${q}`)
  if (at?.includes('.') && at !== 'build.tickets') get(`step ${run} ${at}`, `/api/run/step?run=${q}&step=${at}`)
  // The output of the open step is named by the index, so it is read when the index is there.
  if (at === 'val.run')
    get(`heldout ${run}`, `/api/plan/heldout?run=${q}`, async (r) => (await r.json()).heldout ?? null).then(loadStepOutput)
  if (at === 'plan' || at === 'plan.spec') get(`planlog ${run}`, `/api/plan/log?run=${q}`)
  if (ui.item?.startsWith('s'))
    get(`session ${run} ${ui.item.slice(1)}`, `/api/run/session?run=${q}&id=${encodeURIComponent(ui.item.slice(1))}`)
  if (selected) get(`tsess ${selected}`, `/api/run/ticket?id=${encodeURIComponent(selected)}`)
  if (selected && ui.sess) get(`session ${run} ${ui.sess}`, `/api/run/session?run=${q}&id=${encodeURIComponent(ui.sess)}`)
  loadStepOutput()
}

/** The output of the held-out step a person opened, once for each end of its test. */
function loadStepOutput() {
  const run = currentRun()
  const index = cache.get(`heldout ${run}`)
  if (openStep() !== 'val.run' || !ui.item?.startsWith('h') || !index) return
  const item = ui.item.slice(1)
  const step = index.steps.find((/** @type {{ id: string }} */ s) => s.id === item)
  if (!step?.files.includes('output.txt')) return
  const key = outputKey(index, step)
  if (cache.has(`out ${key}`)) return
  cache.set(`out ${key}`, null)
  const url = `/api/plan/heldout-file?run=${encodeURIComponent(run)}&label=${encodeURIComponent(step.label ?? index.label)}&step=${encodeURIComponent(step.id)}&name=output.txt`
  get(`out ${key}`, url, async (r) => ({ key, text: tail(await r.text()) }))
}

/** The open ticket's passes and its live log. */
function loadTicket() {
  const t = selected && byId.get(selected)
  if (!t) return
  if (t.column !== 'building') dropLog()
  else if (logFor !== t.id || logSrc !== (t.log ?? null)) loadLog(t.id, t.log ?? null)
  loadPipeline(t)
}

function dropLog() {
  logFor = null
  logLines = []
  logOffset = 0
  logPending = null
}

// ---------- the columns ----------

/** The held-out badges of a done ticket (#ui-board-columns): red for a step that ran and
 *  failed, grey for a step the binder could not run (#val-heldout-notrun). Both can show. */
/** @param {any} t */
export function heldoutBadges(t) {
  if (t.column !== 'done') return ''
  const notRun = t.heldOutNotRun ?? []
  return [
    t.heldOutRed
      ? `<button type="button" class="tb tb-heldout" ${t.followUp ? `data-ticket="${esc(t.followUp)}"` : ''} title="The held-out set went red after this merge${t.followUp ? ` — follow-up ${esc(t.followUp)}` : ''}">held-out</button>`
      : '',
    notRun.length
      ? `<span class="tb tb-notrun" title="${notRun.length} held-out step${notRun.length === 1 ? '' : 's'} not run after this merge: the binder could not run ${notRun.length === 1 ? 'it' : 'them'}. Not red, and not green: G2 waits.">not run</span>`
      : '',
  ].join('')
}

/** #ui-board-control-trigger-waits: a trigger moves nothing by itself, so the tile says that it
 *  waits and for what. */
/** @param {BoardTicket} t */
function triggerTitle(t) {
  if (t.triggered) return 'Triggered: it waits for a run of its subtree (start one on the plan card)'
  return t.canTrigger ? 'Build this ticket' : `Cannot build yet: blocked by ${esc(t.openBlockers.join(', '))}`
}

/** @param {BoardTicket} t */
function cardHTML(t) {
  // #ui-board: the badge is for a ticket that retried more than once. The first pass is not a
  // retry, so it shows from the third pass on, and counts retries, not passes.
  const retries = Math.max(0, t.passes - 1)
  const parked = isParked(t)
  const badges = [
    parked ? '<span class="tb tb-parked" title="Parked: a person must act">‖ parked</span>' : '',
    retries > 1 ? `<span class="tb tb-retry" title="${retries} retr${retries === 1 ? 'y' : 'ies'}">↻${retries}</span>` : '',
    t.openBlockers.length
      ? `<span class="tb tb-block" title="blocked by ${esc(t.openBlockers.join(', '))}">⊘${t.openBlockers.length}</span>`
      : '',
    heldoutBadges(t),
    // #ui-board-plan: every ticket links to the card of the plan that created it.
    plansByRun.has(t.run)
      ? `<button type="button" class="tb tb-plan" data-plan="${esc(t.run)}" title="Planned from #${esc(t.run)} — open the plan">◆</button>`
      : '',
  ].join('')
  const trigger =
    t.column === 'ready'
      ? `<button type="button" class="tc-trigger${t.triggered ? ' waits' : ''}" data-trigger="${esc(t.id)}" ${t.canTrigger ? '' : 'disabled'} title="${triggerTitle(t)}" aria-label="${t.triggered ? 'Triggered: waits for a run' : 'Build this ticket'}">${t.triggered ? '…' : '▶'}</button>`
      : ''
  const draggable = t.column === 'ready'
  return `<div class="tcard${t.id === selected ? ' sel' : ''}${t.live ? ' tlive' : ''}${parked ? ' parked' : ''}" data-ticket="${esc(t.id)}" ${draggable ? 'draggable="true"' : ''}>
    <div class="tc-head"><span class="tc-id">${t.live ? '<span class="pulse" title="A build session is running"></span>' : ''}${esc(t.id)}</span><span class="tc-icons">${badges}${trigger}</span></div>
    <span class="tc-title" title="${esc(t.title)}">${esc(t.title)}</span>
  </div>`
}

/** The tickets of one run, or all of them with no run. */
/** @param {string | null} run */
function columnsHTML(run) {
  const cols = COLUMNS.map((c) => {
    const ids = (held().columns[c] ?? []).filter((id) => byId.has(id) && (!run || byId.get(id)?.run === run))
    return `<section class="bcol" data-col="${c}">
      <h3>${c}<span class="bcount">${ids.length}</span></h3>
      <div class="bcards" data-col="${c}">${ids.map((id) => cardHTML(/** @type {BoardTicket} */ (byId.get(id)))).join('')}</div>
    </section>`
  })
  const others = run ? held().tickets.filter((t) => t.run !== run && !t.archived).length : 0
  return `<div class="bcols">${cols.join('')}</div>${
    others ? `<p class="dim others">${num(others)} ticket${others === 1 ? '' : 's'} of other runs: pick the run above.</p>` : ''
  }`
}

const columnCounts = (/** @type {string} */ run) =>
  COLUMNS.map((c) => `<em>${c} <b>${num((held().columns[c] ?? []).filter((id) => byId.get(id)?.run === run).length)}</b></em>`).join('')

/** With a ticket open under them, each column shows at most two cards and scrolls the rest. */
function fitColumns() {
  for (const list of /** @type {NodeListOf<HTMLElement>} */ (opts.drawer.querySelectorAll('.boardmini .bcards'))) {
    const cards = list.querySelectorAll('.tcard')
    if (cards.length <= 2) continue
    list.style.maxHeight = `${Math.ceil(cards[1].getBoundingClientRect().bottom - list.getBoundingClientRect().top) + 2}px`
  }
}

export const PLAN_STATE_LABEL = { creating: 'creating', building: 'building', validating: 'final check', done: 'done', stopped: 'stopped' }
/** @type {Record<string, string>} */
const STEP_LABEL = { spec: 'spec writer', tickets: 'ticket writer', checks: 'checks', final: 'final held-out run: binder' }
/** @type {Record<string, string>} */
const RESULT_LABEL = {
  blocked: 'open cards in the scope',
  'agent-error': 'agent error',
  'spec-invalid': 'invalid spec',
  error: 'plan failed',
}

/** The line under a plan card's title. `run` is the run state of the plan's subtree: while it
 *  waits for a healthy machine, the line says so (#build-machine-healthy). Pure. */
/**
 * @param {any} p
 * @param {any[]} tickets
 * @param {any} [run]
 */
export function planLine(p, tickets, run) {
  if (p.state === 'creating') return p.step ? `${STEP_LABEL[p.step] ?? p.step} running` : 'starting'
  if (p.state === 'stopped')
    return `${RESULT_LABEL[p.result] ?? p.result}${p.failedStep ? ` in ${STEP_LABEL[p.failedStep] ?? p.failedStep}` : ''}`
  const live = tickets.filter((t) => t && !t.archived)
  const done = live.filter((t) => t.column === 'done').length
  if (p.state === 'validating') return `${live.length} tickets merged · final held-out run on the merged tree`
  const waits = run?.machineWaits ?? []
  const waiting = waits.length ? ` · waiting for a healthy machine to build ${waits.join(', ')} again` : ''
  return `${done} of ${live.length} ticket${live.length === 1 ? '' : 's'} done${waiting}`
}

/**
 * #ui-build-resume: Resume and Restart… for a subtree with unfinished work. A run in
 * progress on the subtree or an ancestor disables both and names that run; the disabled
 * controls stay visible (#ui-build-resume). `small` is the plan card's icon form; the drawer
 * has the labelled form. Pure.
 */
/** @param {any} p */
export function planControlsHTML(p, small = false) {
  if (!p.unfinished) return ''
  const own = p.blockedBy === p.run
  const blocked = p.blockedBy ? (own ? 'A run is in progress on this subtree' : `Blocked by the run on #${p.blockedBy}`) : ''
  const off = blocked ? ` disabled title="${esc(blocked)}"` : ''
  const resumeTitle =
    blocked || `Resume: start the merge loop again over the ${p.unfinished} unfinished ticket${p.unfinished === 1 ? '' : 's'}`
  const restartTitle = blocked || 'Restart: end the unfinished work, then plan and run again. Asks first.'
  if (small) {
    return `<button type="button" class="pc-resume" data-resume-subtree="${esc(p.run)}"${off} title="${esc(resumeTitle)}" aria-label="Resume">▶</button><button type="button" class="pc-restart" data-restart-subtree="${esc(p.run)}"${off} title="${esc(restartTitle)}" aria-label="Restart…">↻</button>`
  }
  return `<p><button type="button" class="td-btn" data-resume-subtree="${esc(p.run)}"${off} title="${esc(resumeTitle)}">Resume</button> <button type="button" class="td-btn td-btn-small" data-restart-subtree="${esc(p.run)}"${off} title="${esc(restartTitle)}">Restart…</button></p>${
    // The drawer of a subtree's own run is that plan card already, so its line has no link.
    !blocked
      ? ''
      : own
        ? `<p class="dim">${esc(blocked)}</p>`
        : `<p class="dim">${esc(blocked)} — <button type="button" class="td-tref" data-plan="${esc(p.blockedBy)}">open its plan</button></p>`
  }`
}

/** Resume a subtree's unfinished work (#ui-build-resume). The map card and the plan card
 *  both call it. Resolves to the error text, or null. */
/** @param {string} id */
export async function resumeSubtree(id) {
  const r = await fetch('/api/subtree/resume', { method: 'POST', body: JSON.stringify({ id }) })
  const out = await r.json()
  return r.ok ? null : (out.error ?? 'resume failed')
}

/** Restart a subtree: the one confirmation the map card and the plan card share. It lists what
 *  the restart ends, from the server. Resolves to the error text, or null (also on cancel). */
/** @param {string} id */
export async function restartSubtree(id) {
  const view = await (await fetch(`/api/subtree/build?id=${encodeURIComponent(id)}`)).json()
  if (!confirm(`${(view.restart ?? []).join('\n')}\n\nRestart #${id}?`)) return null
  const r = await fetch('/api/subtree/restart', { method: 'POST', body: JSON.stringify({ id, confirm: true }) })
  const out = await r.json()
  return r.ok ? null : (out.error ?? 'restart failed')
}

/** #ui-board-plan: one card per planned subtree. It also picks the run the map shows. */
/** @param {string | null} run */
function plansHTML(run) {
  const { plans = [], runs } = held()
  if (!plans.length) return ''
  const cards = plans.map((p) => {
    const title = opts.knows(p.run) ? opts.titleOf(p.run) : p.run
    return `<div class="pcard pstate-${esc(p.state)}${p.run === run ? ' sel' : ''}" data-plan="${esc(p.run)}">
      <div class="pc-head">${p.live ? '<span class="pulse" title="The plan agents are running"></span>' : p.state === 'validating' ? '<span class="pulse" title="The final held-out run is running"></span>' : ''}<span class="pc-title" title="${esc(title)}">${esc(title)}</span><span class="pc-state">${PLAN_STATE_LABEL[p.state] ?? esc(p.state)}</span>${
        (p.building
          ? `<button type="button" class="pc-stop" data-stop-build="${esc(p.run)}" title="Stop the build of this subtree">■</button>`
          : '') + planControlsHTML(p, true)
      }</div>
      <div class="pc-meta">${opts.knows(p.run) ? `<a class="ref" href="${esc(cardHref(p.run))}">#${esc(p.run)}</a>` : `#${esc(p.run)}`} · ${esc(
        planLine(
          p,
          p.tickets.map((id) => byId.get(id)),
          runs?.[p.run],
        ),
      )}</div>${planGateHTML(p, runs?.[p.run])}
    </div>`
  })
  return `<section class="plan-row"><h3>plans</h3><div class="pcards">${cards.join('')}</div></section>`
}

/**
 * #ui-board: the last line of a plan card. It holds the gate state of the plan's run, waiting
 * or passed, the note that names a blocking run, and the link to the run digest. The operation
 * that passes the gate is in the drawer of the G2 gate (planApproveHTML). A run whose current scope has a card no ticket cites shows its failed
 * check in place of the gate (#plan-ticket-watch). Empty when the card has nothing to say. Pure.
 */
/**
 * @param {any} p
 * @param {any} run
 */
export function planGateHTML(p, run) {
  const parts = []
  const g2 = run?.gates?.G2
  const text = []
  if (run?.cited && !run.cited.ok) {
    text.push(`<span class="gate-state waiting">cards-cited fails</span> ${esc(run.cited.detail)} · plan the subtree again`)
  } else if (g2?.waiting) {
    const passed = g2.passed && g2.passed === g2.waiting
    text.push(
      passed
        ? `<span class="gate-state passed">G2 passed</span> for ${esc(g2.passed.slice(0, 8))}`
        : '<span class="gate-state waiting">G2 waits for you</span>',
    )
  }
  // #build-run-monitor: the last thing the run monitor told; the digest lists them all.
  const told = run?.told ?? []
  if (told.length) text.push(`<span class="gate-state waiting">run monitor (${told.length})</span> ${esc(told.at(-1).replaceAll('`', ''))}`)
  if (p.unfinished && p.blockedBy && p.blockedBy !== p.run)
    text.push(`blocked by the run on <button type="button" class="td-tref" data-plan="${esc(p.blockedBy)}">#${esc(p.blockedBy)}</button>`)
  const title = [g2?.waiting ? (g2.reason ?? '') : '', g2?.waiting ? `tree ${g2.waiting.slice(0, 8)}` : ''].filter(Boolean).join(' · ')
  if (text.length) parts.push(`<span class="pc-gt"${title ? ` title="${esc(title)}"` : ''}>${text.join(' · ')}</span>`)
  if (run?.digest)
    parts.push(
      `<button type="button" class="td-tref" data-plan="${esc(p.run)}" data-at="end.digest" title="Open the run digest">digest</button>`,
    )
  return parts.length ? `<div class="pc-gate">${parts.join('')}</div>` : ''
}

/**
 * #ui-board-plan-approve: in the drawer of the G2 gate, the operation that passes a
 * waiting G2. Empty when G2 does not wait, or has passed for the tree it waits on. Pure.
 */
/**
 * @param {any} p
 * @param {any} run
 */
export function planApproveHTML(p, run) {
  const g2 = run?.gates?.G2
  if (!g2?.waiting || g2.passed === g2.waiting) return ''
  const why = [g2.reason ?? '', `tree ${g2.waiting.slice(0, 8)}`].filter(Boolean).join(' · ')
  return `<div class="td-approve"><span class="gate-state waiting">G2 waits for you</span> <span class="dim">${esc(why)}</span><br>Approve the run in a terminal: <code>werk gate ${esc(p.run)} approve --actor you</code></div>`
}

/** @param {string} text */
function say(text) {
  const box = /** @type {HTMLElement | null} */ (opts.root.querySelector('#board-msg'))
  if (!box) return
  box.textContent = text
  box.hidden = false
  clearTimeout(msgTimer)
  msgTimer = setTimeout(() => (box.hidden = true), 6000)
}

/**
 * @param {string} path
 * @param {object} body
 */
async function act(path, body) {
  try {
    const r = await fetch(path, { method: 'POST', body: JSON.stringify(body) })
    const out = await r.json()
    if (!r.ok) say(out.error ?? `${path} failed`)
  } catch (err) {
    say(/** @type {Error} */ (err).message)
  }
  await refreshBoard()
}

// ---------- drawing ----------

/** Put new HTML into a part, only when it differs, and keep the scroll of `keep`. */
/**
 * @param {HTMLElement} part
 * @param {'root' | 'drawer'} name
 * @param {string} html
 * @param {string[]} keep
 * @param {() => void} [fill] draws what the HTML leaves empty, before the positions go back
 */
function put(part, name, html, keep, fill) {
  if (painted[name] === html && part.childElementCount) return false
  const restore = holdScroll(part, keep)
  part.innerHTML = html
  painted[name] = html
  fill?.()
  restore()
  return true
}

const BOXES = ['.bcols', '.bcards', '.td-log', '.pipe', 'pre', '.body table', '.ho-grid', '.ho-list', '.dr-scroll', '.dr-rail', '.rbody']

function render() {
  if (!data) return
  const run = currentRun()
  const map = run ? mapOf(run) : undefined
  const at = openStep()
  const big = !!at && isBig(ui, 1, height())
  renderRoot(run, map, at, big)
  renderDrawer(run, map, at, big)
}

/**
 * @param {string | null} run
 * @param {RunView | null | undefined} map
 * @param {string | null} at
 * @param {boolean} big
 */
function renderRoot(run, map, at, big) {
  let body = ''
  // With no run to draw, the board is its columns.
  if (!run || map === null) body = columnsHTML(null)
  else if (map === undefined) body = at ? '' : '<p class="dim">Loading the run…</p>'
  else if (at && big)
    body = teaserHTML({ level: 1, label: 'run map', title: 'Close the drawer and show the run map again', parts: mapParts(map, at) })
  else body = `${mapHTML(map, at)}${at ? '' : nowHTML(map)}`
  const changed = put(
    opts.root,
    'root',
    `<div class="board-msg" id="board-msg" hidden></div>${at && big ? '' : plansHTML(run)}${body}`,
    BOXES,
  )
  if (changed) frame(() => drawWires(opts.root))
}

const ticketRef = (/** @type {string} */ id) => {
  const t = byId.get(id)
  const done = t?.column === 'done'
  return `<li><button type="button" class="td-tref${done ? ' done' : ''}" data-ticket="${esc(id)}">${esc(id)}</button>${t ? ` <span class="dim">${esc(t.title)} · ${t.column}</span>` : ' <span class="dim">not on the board</span>'}</li>`
}

const tref = (/** @type {string} */ id) =>
  `<button type="button" class="td-tref${byId.get(id)?.column === 'done' ? ' done' : ''}" data-ticket="${esc(id)}">${esc(id)}</button>`

/** md.js has no task lists. An acceptance criterion's box becomes a glyph, not "[ ]". */
const checkboxes = (/** @type {string} */ body) =>
  body.replace(/^(\s*[-*]\s+)\[ \]\s+/gm, '$1☐ ').replace(/^(\s*[-*]\s+)\[[xX]\]\s+/gm, '$1☑ ')

const cardRef = (/** @type {string} */ c) =>
  opts.knows(c)
    ? `<a class="ref" href="${esc(cardHref(c))}" title="${esc(opts.titleOf(c))}">#${esc(c)}</a>`
    : `<span class="dim">#${esc(c)}</span>`

const slice = (/** @type {string} */ text) => opts.md(checkboxes(text), opts.knows)

/** @param {string} run */
function sectionCtx(run) {
  const plan = plansByRun.get(run)
  const state = held().runs?.[run]
  const digest = splitDigest(state?.digest?.text)
  const index = cache.get(`heldout ${run}`)
  const picked = ui.item?.startsWith('h') ? ui.item.slice(1) : null
  const step = picked ? index?.steps.find((/** @type {{ id: string }} */ s) => s.id === picked) : null
  return {
    tickets: byId,
    ref: cardRef,
    tref,
    md: slice,
    base: BASE,
    spec: cache.get(`planlog ${run}`)?.spec,
    cards: digest.cards,
    approve: plan ? planApproveHTML(plan, state) : '',
    heldout: index,
    output: step ? cache.get(`out ${outputKey(index, step)}`) : null,
    session: ui.item?.startsWith('s') ? cache.get(`session ${run} ${ui.item.slice(1)}`) : null,
  }
}

/** #ui-build-button, #ui-build-resume: what a person can do with the run's subtree. */
/** @param {string} run */
function runControls(run) {
  const p = plansByRun.get(run)
  if (!p) return ''
  const stop = p.building ? `<p><button type="button" class="td-btn" data-stop-build="${esc(run)}">■ stop the build</button></p>` : ''
  const planned = p.planned?.length
    ? `<p>${num(p.planned.length)} ticket${p.planned.length === 1 ? '' : 's'} new or rewritten${p.archived?.length ? `, ${num(p.archived.length)} archived` : ''}</p>`
    : ''
  const subtree = `<p>${opts.knows(run) ? cardRef(run) : `<span class="dim">#${esc(run)} — not on the map</span>`}</p><p class="dim">${esc(
    planLine(
      p,
      p.tickets.map((/** @type {string} */ id) => byId.get(id)),
      held().runs?.[run],
    ),
  )}</p>`
  return sec('Subtree', subtree) + sec('Planned', planned) + sec('Build', stop + planControlsHTML(p))
}

const sizeOf = (/** @type {number} */ level) => isBig(ui, level, height())

/** The drawer of one row, or of one session: its own head and a body that scrolls. */
const itemHTML = (/** @type {import('./run-sections.js').ItemView} */ v, /** @type {number} */ level) =>
  `${headHTML({ id: v.id, title: v.title, level, big: sizeOf(level), badge: badge(v.state, v.word) })}<div class="rbody">${v.banner}${v.stats}<div class="rpad">${v.body}</div></div>`

/** The frame of the bottom drawer. */
/** @param {{ section: any, inner: string, big: boolean, kind?: string }} frame */
function levelOne({ section, inner, big, kind = 'fixed' }) {
  return `<div class="dr1 dr-${kind}" data-level="1">${headHTML({
    id: section.path,
    title: section.name,
    level: 1,
    big,
    badge: badge(section.state),
    live: section.live,
  })}${inner}</div>`
}

const railHTML = (/** @type {string} */ rail) =>
  `<aside class="td-side dr-rail"><button type="button" class="td-sidetoggle" data-side-toggle title="Show or hide the rail" aria-label="Show or hide the rail"></button><div class="td-sidebody">${rail}</div></aside>`

/**
 * @param {string} run
 * @param {RunView} map
 * @param {string} at
 * @param {boolean} big
 */
function stepDrawer(run, map, at, big) {
  const stage = STAGE_IDS.includes(at)
  let section
  if (stage) {
    const s = stageSection(map, at)
    const log = at === 'plan' ? planLogHTML(cache.get(`planlog ${run}`)?.lines, STEP_LABEL) : ''
    section = { ...s, path: `${run} · ${s.name.toLowerCase()}`, live: s.state === 'run', main: s.main + log, item: null }
  } else {
    section = stepSection(map, at, cache.get(`step ${run} ${at}`) ?? null, { ...ui, filter, hoTicket }, sectionCtx(run))
  }
  const controls = at === 'plan' || at === 'build' ? runControls(run) : ''
  const item = section.item
  const left = `<div class="dr-scroll"><div class="dr-top">${section.banner}${section.stats}</div><div class="dr-main">${section.main}</div></div>`
  return levelOne({
    section,
    big,
    inner: `<div class="dr-grid${item ? ' has-item' : ''}">${railHTML(section.rail + controls)}<div class="dr-body">${splitHTML(
      left,
      item ? itemHTML(item, 2) : '',
      { teaser: section.teaser ?? 'list', level: 2, big: sizeOf(2) },
    )}</div></div>`,
  })
}

/** #ui-board: the Tickets step. The columns, or the short columns with a ticket under them. */
/**
 * @param {string} run
 * @param {RunView | null | undefined} map
 * @param {boolean} big
 */
function ticketsDrawer(run, map, big) {
  const step = map?.steps['build.tickets']
  const mine = held().tickets.filter((t) => t.run === run && !t.archived)
  const merged = mine.filter((t) => t.column === 'done').length
  const parked = mine.filter(isParked).length
  const building = mine.filter((t) => t.live).length
  // A ticket can sit in building with no session: the column says more than the live count.
  const idle = mine.filter((t) => t.column === 'building' && !t.live).length
  const section = {
    path: `${run} · build + merge / tickets`,
    name: 'Tickets',
    state: step?.state ?? 'idle',
    live: building > 0,
  }
  const t = selected && byId.get(selected)
  if (t) {
    const mini = sizeOf(2)
      ? teaserHTML({ level: 2, label: 'board', title: 'Close the ticket and show the board again', parts: columnCounts(run) })
      : `<div class="boardmini">${columnsHTML(run)}</div>`
    return levelOne({
      section,
      big,
      kind: 'flow',
      inner: `<div class="tickets-open">${mini}<div class="tdraw" data-level="2">${ticketHTML(t)}</div></div>`,
    })
  }
  const sentence = `${num(merged)} of ${num(mine.length)} ticket${mine.length === 1 ? '' : 's'} merged${parked ? `, ${num(parked)} parked` : ''}. ${
    building ? `${num(building)} building now` : 'Nothing builds now'
  }${idle ? `, ${num(idle)} in building with no session` : ''}`
  const top = `${bannerOf(section.state, sentence, 'Open a card to see its build.')}${step ? factCells(step.facts, 'agent', { running: building > 0 }) : ''}`
  const rail = step ? sec('About', `<p>${esc(step.about)}</p>`) : ''
  return levelOne({
    section,
    big,
    kind: 'flow',
    inner: `<div class="dr-grid">${railHTML(rail + runControls(run))}<div class="dr-body"><div class="dr-top">${top}</div><div class="dr-main">${columnsHTML(run)}</div></div></div>`,
  })
}

// ---------- the ticket drawer ----------

/** The rest of the Ticket tab: sections that only some tickets have. */
/**
 * @param {BoardTicket} t
 * @param {NonNullable<BoardTicket['text']> | Record<string, never>} text
 */
function ticketExtras(t, text) {
  // #ui-board-drawer: the cards the builds proposed, or that they made none.
  const made = opts.decisionsOf?.(t)
  const decisions = !made
    ? ''
    : made.cards.length
      ? `<ul>${made.cards.map((c) => `<li>${cardRef(c.id)} <span class="dim">${c.proposed ? 'proposal' : 'accepted'}</span></li>`).join('')}</ul>`
      : `<p>No new card.${made.followed.length ? ` Followed ${made.followed.map(cardRef).join(' ')}.` : ''}</p>`
  const red = t.heldOutRed
    ? `<p class="td-heldout">held-out red${t.heldOutFailed.length ? ` — ${t.heldOutFailed.length} failed` : ''}</p>${
        t.heldOutFailed.length ? `<ul class="td-heldout-list">${t.heldOutFailed.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>` : ''
      }${
        t.followUps?.length
          ? `<p>Follow-up${t.followUps.length === 1 ? '' : 's'}: ${t.followUps.map((f) => `<button type="button" class="td-tref" data-ticket="${esc(f)}">${esc(f)}</button>`).join(' ')}</p>`
          : ''
      }`
    : ''
  // #val-heldout-notrun: apart from the red steps, and with no follow-up.
  const notRun = (t.heldOutNotRun ?? []).length
    ? `<p class="td-notrun">not run — ${t.heldOutNotRun.length} step${t.heldOutNotRun.length === 1 ? '' : 's'} the binder could not run</p><ul class="td-notrun-list">${t.heldOutNotRun.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>`
    : ''
  const merge =
    t.lastMerge && !t.lastMerge.green
      ? `<p class="td-red">merge red${t.lastMerge.cmd ? `: <code>${esc(t.lastMerge.cmd)}</code>` : ''}${t.lastMerge.code != null ? ` exit ${t.lastMerge.code}` : ''}</p>${t.lastMerge.detail ? `<pre class="td-pre">${esc(t.lastMerge.detail.slice(-600))}</pre>` : ''}`
      : t.lastMerge?.green
        ? `<p>merged${t.lastMerge.commit ? ` at <code>${esc(t.lastMerge.commit.slice(0, 8))}</code>` : ''}</p>`
        : ''
  const followUpOf = t.followUpOf
    ? `<ul>${ticketRef(t.followUpOf)}</ul>${(t.steps ?? []).length ? `<p class="dim">to make green: ${t.steps.map((x) => `<code>${esc(x)}</code>`).join(' ')}</p>` : ''}`
    : ''
  const planRef = plansByRun.get(t.run)
  return [
    sec(
      'Plan',
      planRef
        ? `<p><button type="button" class="td-tref" data-plan="${esc(t.run)}">plan #${esc(t.run)}</button> <span class="dim">${PLAN_STATE_LABEL[planRef.state] ?? ''}</span></p>`
        : '',
    ),
    sec('Follow-up of', followUpOf),
    // #build-agent-decisions: what the agents decided while they built this ticket.
    sec('Decisions made by the agent', decisionsHTML(t.decisions, { ref: cardRef })),
    sec('Decisions', decisions),
    sec('Reason', t.reason ? `<p>${esc(t.reason)}</p>` : ''),
    sec('Merge', merge),
    sec('Held-out', red + notRun),
    sec(
      'Stories',
      (text.stories ?? []).length ? `<p>${text.stories.map(esc).join(', ')}</p>` : '<p class="dim">none — an internal ticket</p>',
    ),
  ].join('')
}

/** What the ticket asks, what holds it, what it rests on and touches (#ui-board-ticket-view). */
/** @param {BoardTicket} t */
function ticketTab(t) {
  const text = t.text ?? {}
  const cites = (text.cites ?? []).map(cardRef).join(' ')
  const side = [
    sec('Dependencies', miniHTML(t, byId)),
    sec('Cited cards', cites),
    sec('Touches', (text.touches ?? []).length ? `<p>${text.touches.map(esc).join(', ')}</p>` : ''),
    ticketExtras(t, text),
  ].join('')
  const body = text.body ? slice(text.body) : '<p class="dim">The ticket file is missing or has no text.</p>'
  return `<div class="ttab"><div class="td-sec tbrief"><h4>Brief</h4><div class="td-slice body">${body}</div></div><div class="tside">${side}</div></div>`
}

const sinceHTML = (/** @type {string} */ at) => `<span class="td-since" data-since="${esc(at)}" title="${esc(at)}">${elapsed(at)}</span>`

/** @param {BoardTicket} t */
function logBarHTML(t) {
  return `<div class="td-logbar">${
    t.live
      ? `<span class="pulse"></span><span class="live">agent running</span>${t.liveSince ? ` · session ${sinceHTML(t.liveSince)}` : ''}`
      : `<span>agent not running</span>${t.lastEnd ? ` · last session ${esc(t.lastEnd)}` : ''}`
  }${t.since ? `<span class="dim">in building ${sinceHTML(t.since)}</span>` : ''}</div>`
}

const logBoxHTML = () =>
  '<div class="td-logwrap"><div class="td-log" aria-live="polite"></div><button type="button" class="td-logbig" data-log-big title="Make the log bigger, or back" aria-label="Make the log bigger, or back"></button></div>'

/** The open tab of a ticket. */
/** @param {BoardTicket} t */
function tabOf(t) {
  if (ui.tab) return ui.tab
  if (autoTab?.id === t.id) return autoTab.tab
  const loaded = pipeFor === t.id
  const tab = defaultTab(t, { loaded, rows: loaded ? rowsOf(pipe).length : 0, report: loaded && !!reportOf(pipe) })
  if (loaded) autoTab = { id: t.id, tab }
  return tab
}

/** @param {BoardTicket} t */
function ticketHTML(t) {
  const tab = tabOf(t)
  const sessions = cache.get(`tsess ${t.id}`)
  const building = t.column === 'building'
  const mine = pipeFor === t.id ? pipe : null
  const archive = t.canArchive ? `<button type="button" class="td-archive" data-archive="${esc(t.id)}">Archive</button>` : ''
  const head = headHTML({
    id: t.id,
    live: t.live,
    title: t.title,
    level: 2,
    big: sizeOf(2),
    // The chip names the column; its colour is the ticket's state.
    badge: `<span class="td-col st-${stateOfTicket(t, mine)}">${t.column}${t.since && !building ? ` · ${sinceHTML(t.since)}` : ''}${t.archived ? ' · archived' : ''}</span>`,
    extra: archive,
  })
  const numbers = sessions?.facts ? factCells(sessions.facts, 'agent', { running: t.live }) : ''
  let body
  if (tab === 'ticket') body = `<div class="sect">${ticketTab(t)}</div>`
  else if (tab === 'report') {
    const rep = reportOf(mine)
    body = `<div class="sect tv-reportsect">${
      mine
        ? reportHTML(t.id, rep, rep ? reports.get(rep.dir) : undefined, { render: (x) => md(x, opts.knows), base: BASE })
        : '<p class="dim">Loading…</p>'
    }</div>`
  } else {
    body = `${building ? `<div class="sect tv-logsect">${logBarHTML(t)}${logBoxHTML()}</div>` : ''}<div class="sect"><div class="tv-build"></div></div><div class="sect tv-records">${ticketSessionsHTML(sessions, ui.sess)}</div>`
  }
  const main = `<div class="dr-top"><div class="tv-banner"></div>${numbers}</div>${ticketTabsHTML(tab)}<div class="tbody">${body}</div>`
  let right = ''
  if (ui.sess) {
    const loaded = cache.get(`session ${t.run} ${ui.sess}`)
    const row = sessions?.sessions.find((/** @type {{ id: number }} */ s) => String(s.id) === ui.sess)
    const shown = loaded ?? (row && { session: row })
    if (shown) right = itemHTML(sessionView(shown, { tref, loading: !loaded }), 3)
  }
  return `${head}${splitHTML(main, right, { teaser: 'ticket', level: 3, big: sizeOf(3) })}`
}

const ticketCtx = () => ({
  tickets: byId,
  ref: cardRef,
  outputs,
  reports,
  render: (/** @type {string} */ text) => md(text, opts.knows),
  base: BASE,
})

/** The banner and the passes, drawn from the pipeline read last. The log above them is not
 *  touched, so a live log keeps its place. */
function paintBuild() {
  const t = selected && byId.get(selected)
  const drawer = opts.drawer
  const banner = drawer.querySelector('.tdraw .tv-banner')
  if (!t || !banner) return
  const ctx = ticketCtx()
  const mine = pipeFor === t.id ? pipe : null
  banner.innerHTML = bannerHTML(t, mine, ctx)
  const build = drawer.querySelector('.tv-build')
  if (!build) return
  // Another box of the pass is another output: only the row of boxes keeps its place then.
  const shown = `${t.id} ${view.sel?.p} ${view.sel?.k}`
  const restore = holdScroll(build, build.dataset.shown === shown ? undefined : ['.pipe'])
  build.dataset.shown = shown
  // The report has its own tab.
  build.innerHTML = buildHTML(t, mine, view, ctx)
  build.querySelector('.tv-report')?.remove()
  const row = rowsOf(mine)[view.sel?.p]
  const sessions = cache.get(`tsess ${t.id}`)?.sessions
  if (row && sessions) {
    const html = boxSessionsHTML(boxSessions(sessions, row.att.build, row.ps.pass, view.sel.k), Number(ui.sess))
    build.querySelector('.detail .db')?.insertAdjacentHTML('beforeend', html)
  }
  restore()
  frame(() => drawLines(build))
}

function resetPipe() {
  pipe = null
  pipeFor = null
  pipeStamp = null
  view = { sel: null }
  outputs = new Map()
  reports = new Map()
  pipeSeq++
}

/** The pipeline of the open ticket: read when it opens, while it builds, and when the board
 *  changed. An older answer is dropped. */
async function loadPipeline(t) {
  if (pipeFor === t.id && !t.live && t.column !== 'building' && pipeStamp === data?.seq) return
  const seq = ++pipeSeq
  const stamp = data?.seq ?? null
  let out = null
  try {
    out = await (await fetch(`/api/ticket/pipeline?id=${encodeURIComponent(t.id)}`)).json()
  } catch {}
  if (seq !== pipeSeq || selected !== t.id) return
  // A server that cannot answer (an older process, a failed read) must not leave "Loading".
  if (!out?.attempts) out = { attempts: [], error: true }
  const first = pipeFor !== t.id
  pipe = out
  pipeFor = t.id
  pipeStamp = stamp
  view.sel = first || !view.sel ? defaultSel(pipe) : keepSel(pipe, view.sel)
  render()
  loadOutput()
  loadReport()
}

const clock = (/** @type {string | undefined} */ at) => {
  const d = at ? new Date(at) : null
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleTimeString([], { hour12: false }) : ''
}

/** A line is `{ text, at }`; `at` is missing on a line the session wrote with no time. */
/** @param {LogLine | string} l */
function logLineHTML(l) {
  const { text, at } = typeof l === 'string' ? { text: l } : l
  return `<div class="tl"><span class="tl-at" title="${esc(at ?? '')}">${clock(at)}</span><span>${esc(text)}</span></div>`
}

/** The preview is a window onto a running session, so it is fetched when a building ticket
 *  opens and dropped when the ticket leaves building. */
/**
 * @param {string} id
 * @param {string | null} src
 */
async function loadLog(id, src) {
  // A second read of the same log keeps the held lines until the answer comes, so a redraw in
  // between does not show an empty preview.
  if (logFor !== id || logSrc !== src) {
    logLines = []
    logOffset = 0
  }
  logFor = id
  logSrc = src
  logPending = []
  const queued = logPending
  try {
    // `id` is not the first parameter: EasyPrivacy, on by default in common ad blockers, blocks
    // every address that holds `/log?id=`, and the preview then stays empty.
    const out = await (await fetch(`/api/ticket/log?view=preview&id=${encodeURIComponent(id)}`)).json()
    if (logPending !== queued) return // a newer load, or the drawer moved on
    if (selected !== id) {
      logPending = null
      return
    }
    if (out.lines) {
      logLines = out.lines
      logOffset = out.offset ?? 0
    }
  } catch {}
  if (logPending !== queued) return
  logPending = null
  const box = opts.drawer.querySelector('.td-log')
  if (box) {
    box.innerHTML = logLines.map(logLineHTML).join('') || '<div class="tl dim">waiting for the session to write…</div>'
    box.scrollTop = box.scrollHeight
  }
  for (const msg of queued) onTicketLog(msg)
}

/** #ui-board-report: the newest report is read once its pass names it. A pass never writes its
 *  folder again after it ends, so a folder is read once. */
async function loadReport() {
  const rep = reportOf(pipe)
  if (!rep || reports.has(rep.dir) || !selected) return
  const id = selected
  let out = 'error'
  try {
    const r = await fetch(`/api/ticket/report?id=${encodeURIComponent(id)}&dir=${encodeURIComponent(rep.dir)}`)
    if (r.ok) out = await r.json()
  } catch {}
  if (selected !== id) return
  reports.set(rep.dir, out)
  renderDrawer()
}

/** A check's output is read when its box is open. */
async function loadOutput() {
  const box = rowsOf(pipe)[view.sel?.p]?.ps.boxes.find((b) => b.key === view.sel.k)
  const file = box?.detail?.kind === 'check' ? box.detail.outputFile : null
  if (!file || box.state === 'idle' || outputs.has(file) || !selected) return
  const id = selected
  outputs.set(file, 'loading')
  let out = 'error'
  try {
    const r = await fetch(`/api/ticket/step-output?id=${encodeURIComponent(id)}&file=${encodeURIComponent(file)}`)
    if (r.ok) out = await r.json()
  } catch {}
  if (selected !== id) return
  outputs.set(file, out)
  paintBuild()
}

function renderDrawer(run = currentRun(), map = run ? mapOf(run) : undefined, at = openStep(), big = !!at && isBig(ui, 1, height())) {
  const drawer = opts.drawer
  const known = at === 'build.tickets' || (map && (STAGE_IDS.includes(at) || map.steps[at]))
  if (!run || !at || !known) {
    drawer.hidden = true
    drawer.innerHTML = ''
    painted.drawer = ''
    drawn = { at: null, item: null }
    return
  }
  drawer.hidden = false
  drawer.classList.toggle('side-off', railOff)
  drawer.classList.toggle('log-big', logBig)
  const html = at === 'build.tickets' ? ticketsDrawer(run, map, big) : stepDrawer(run, map, at, big)
  // Another step starts at its top; another row keeps the place of the list beside it.
  const item = `${ui.item} ${selected} ${ui.tab} ${ui.sess}`
  const keep =
    drawn.at !== `${run} ${at}` ? [] : drawn.item === item ? BOXES : BOXES.filter((k) => k !== '.rbody' && k !== '.pipe' && k !== 'pre')
  drawn = { at: `${run} ${at}`, item }
  const changed = put(drawer, 'drawer', html, keep, () => {
    const box = selected ? drawer.querySelector('.tv-logsect .td-log') : null
    if (box) {
      box.innerHTML =
        (logFor === selected ? logLines.map(logLineHTML).join('') : '') || '<div class="tl dim">waiting for the session to write…</div>'
      box.scrollTop = box.scrollHeight
    }
    if (selected) paintBuild()
  })
  if (changed) frame(fitColumns)
  else if (selected) paintBuild()
}

// ---------- clicks ----------

/** @param {any} e */
function onClick(e) {
  const find = (/** @type {string} */ sel) => /** @type {any} */ (e.target).closest(sel)
  const ref = find('a.ref')
  if (ref && !e.shiftKey) {
    e.preventDefault()
    opts.openCard(cardOfHref(ref.getAttribute('href')))
    return
  }
  const trig = find('[data-trigger]')
  if (trig) {
    e.stopPropagation()
    act('/api/ticket/trigger', { id: trig.dataset.trigger })
    return
  }
  const arch = find('[data-archive]')
  if (arch) {
    const t = byId.get(arch.dataset.archive)
    const question =
      `Archive "${t?.title ?? arch.dataset.archive}"?\n\n` +
      // #ui-board-control: archive is the only way to end a build.
      (t?.column === 'building' ? 'This ends its build. The build branch stays.\n\n' : '') +
      'It leaves the board, but it is never deleted. An agent can restore it ' +
      `(werk ticket restore ${arch.dataset.archive} --reason "...").\n\n` +
      'Why does it leave? The reason is what a person reads before a restore.'
    // #ui-board-control: the confirmation asks for a reason and refuses an empty one. Cancel
    // archives nothing.
    let reason = prompt(question, '')
    while (reason !== null && !reason.trim()) reason = prompt(`An archive needs a reason that is not empty.\n\n${question}`, '')
    if (reason !== null) {
      close(2)
      selected = null
      act('/api/ticket/archive', { id: arch.dataset.archive, reason: reason.trim() })
    }
    return
  }
  const resume = find('[data-resume-subtree]')
  if (resume) {
    e.stopPropagation()
    resumeSubtree(resume.dataset.resumeSubtree).then(
      (err) => {
        if (err) say(err)
        return refreshBoard()
      },
      (err) => say(err.message),
    )
    return
  }
  const restart = find('[data-restart-subtree]')
  if (restart) {
    e.stopPropagation()
    restartSubtree(restart.dataset.restartSubtree).then(
      (err) => {
        if (err) say(err)
        return refreshBoard()
      },
      (err) => say(err.message),
    )
    return
  }
  const stopBuild = find('[data-stop-build]')
  if (stopBuild) {
    e.stopPropagation()
    const run = stopBuild.dataset.stopBuild
    if (confirm(`Stop the build of #${run}? The plan or the merge loop ends, and the tickets it was building go back to ready.`))
      act('/api/subtree/stop', { run })
    return
  }
  const shut = find('[data-close]')
  if (shut) {
    close(Number(shut.dataset.close))
    return
  }
  const size = find('[data-big]')
  if (size) {
    const level = Number(size.dataset.big)
    go({ ...ui, at: openStep(), big: { ...ui.big, [level]: !sizeOf(level) } }, selected, true)
    return
  }
  if (find('[data-log-big]')) {
    logBig = !logBig
    store?.setItem('werk-drawer-log', logBig ? 'big' : 'normal')
    opts.drawer.classList.toggle('log-big', logBig)
    return
  }
  if (find('[data-side-toggle]')) {
    railOff = !railOff
    store?.setItem('werk-drawer-side', railOff ? 'off' : 'on')
    opts.drawer.classList.toggle('side-off', railOff)
    frame(() => drawWires(opts.root))
    return
  }
  const dtab = find('[data-dtab]')
  if (dtab) {
    go({ ...ui, at: openStep(), tab: dtab.dataset.dtab, sess: null }, selected, true)
    return
  }
  const pass = find('button[data-row]')
  if (pass && pipe) {
    view.sel = boxDefault(pipe, +pass.dataset.row)
    paintBuild()
    loadOutput()
    return
  }
  const boxEl = find('.box[data-k]')
  if (boxEl && pipe) {
    if (!boxEl.classList.contains('st-idle')) {
      view.sel = { p: +boxEl.dataset.p, k: boxEl.dataset.k }
      paintBuild()
      loadOutput()
    }
    return
  }
  const chip = find('[data-filter]')
  if (chip) {
    filter = { ...filter, [chip.dataset.filter]: chip.dataset.v }
    if (chip.dataset.filter === 'ho') hoTicket = ''
    render()
    return
  }
  const hot = find('[data-ho-ticket]')
  if (hot) {
    hoTicket = hot.dataset.hoTicket === hoTicket ? '' : hot.dataset.hoTicket
    render()
    return
  }
  // Not `data-go`: the page takes that one as a move to a map card.
  const step = find('[data-nav]')
  if (step) {
    const { nav: at, item } = step.dataset
    // A second click on the open box of the map closes its drawer.
    if (at === openStep() && !item && !selected && step.matches('.mbox, .sh, .lh')) close(1)
    else go(openAt(ui, at, item ?? null), null)
    return
  }
  const row = find('[data-item]')
  if (row) {
    const item = row.dataset.item
    if (find('.tdraw')) go({ ...ui, at: 'build.tickets', sess: ui.sess === item.slice(1) ? null : item.slice(1) })
    else go({ ...ui, item: ui.item === item ? null : item })
    return
  }
  const plan = find('[data-plan]')
  if (plan) {
    e.stopPropagation()
    const run = plan.dataset.plan
    const at = plan.dataset.at ?? 'plan'
    if (plan.classList.contains('pcard') && run === currentRun() && openStep() === at) close(1)
    else go({ ...openAt(ui, at), run }, null)
    return
  }
  const card = find('[data-ticket]')
  if (card) {
    const id = card.dataset.ticket
    if (!byId.has(id)) say(`${id} is not on the board`)
    else if (id === selected && card.classList.contains('tcard')) close(2)
    else go({ ...openAt(ui, 'build.tickets'), run: byId.get(id).run }, id)
  }
}

// ---------- drag: reorder in ready, trigger into building ----------

/** @param {any} e */
function onDragStart(e) {
  const card = e.target.closest('.tcard[draggable="true"]')
  if (!card) return
  drag = { id: card.dataset.ticket, from: byId.get(card.dataset.ticket)?.column }
  e.dataTransfer.effectAllowed = 'move'
  e.dataTransfer.setData('text/plain', drag.id)
  card.classList.add('dragging')
}

/** @param {any} e */
function onDragEnd(e) {
  e.target.closest?.('.tcard')?.classList.remove('dragging')
  clearDropMarks()
  drag = null
}

function clearDropMarks() {
  for (const x of document.querySelectorAll('.drop-ok')) x.classList.remove('drop-ok')
  for (const x of document.querySelectorAll('.drop-line')) x.remove()
}

/** Where a drag may land: the person's moves in #ui-board-control, nothing else. */
/** @param {string} to */
function allowed(to) {
  if (!drag) return false
  if (drag.from === 'ready') return to === 'ready' || (to === 'building' && byId.get(drag.id)?.canTrigger)
  // A build is not stopped by a drag: archiving its ticket in the drawer ends it.
  return false
}

/** The card in ready that the dragged card would sit before, by the pointer's height. */
/**
 * @param {Element} list
 * @param {number} y
 * @returns {HTMLElement | null}
 */
function beforeCard(list, y) {
  for (const c of list.querySelectorAll('.tcard:not(.dragging)')) {
    const r = c.getBoundingClientRect()
    if (y < r.top + r.height / 2) return c
  }
  return null
}

/** @param {any} e */
function onDragOver(e) {
  const col = e.target.closest('.bcol')
  if (!col || !allowed(col.dataset.col)) return
  e.preventDefault()
  e.dataTransfer.dropEffect = 'move'
  clearDropMarks()
  col.classList.add('drop-ok')
  if (col.dataset.col === 'ready' && drag.from === 'ready') {
    const list = col.querySelector('.bcards')
    const line = document.createElement('div')
    line.className = 'drop-line'
    list.insertBefore(line, beforeCard(list, e.clientY))
  }
}

/** @param {any} e */
function onDragLeave(e) {
  const col = e.target.closest('.bcol')
  if (col && !col.contains(e.relatedTarget)) clearDropMarks()
}

/** @param {any} e */
function onDrop(e) {
  const col = e.target.closest('.bcol')
  if (!col || !drag || !allowed(col.dataset.col)) return
  e.preventDefault()
  const { id, from } = drag
  const to = col.dataset.col
  const list = col.querySelector('.bcards')
  const before = beforeCard(list, e.clientY)?.dataset.ticket ?? null
  clearDropMarks()
  drag = null
  if (from === 'ready' && to === 'building') return act('/api/ticket/trigger', { id })
  if (from === 'ready' && to === 'ready') {
    const ids = (data.columns.ready ?? []).filter((x) => x !== id)
    const at = before ? ids.indexOf(before) : ids.length
    ids.splice(at < 0 ? ids.length : at, 0, id)
    if (ids.join() === (data.columns.ready ?? []).join()) return
    return act('/api/ticket/reorder', { ids })
  }
}
