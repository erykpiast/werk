// The ticket's full view, as HTML strings: the status line, the dependency graph, and the build
// attempts as pipelines of stage boxes. See #ui-board-ticket-view, #ui-board-status,
// #ui-board-pipeline. Pure: every function takes its data and returns text or a value, so a
// test calls it with no page. The drawer in board.js puts the text on the page and fetches
// the data (/api/ticket/pipeline, /api/ticket/step-output).
//
// Nothing here guesses. A detail the pipeline log does not hold says "not recorded".

export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])

const ST_LABEL = { pass: 'passed', fail: 'failed', skip: 'failed, not counted', run: 'running', idle: 'not started', wait: 'waiting' }
const ST_WORD = { run: 'running', fail: 'failed', skip: 'failed, does not count against the cap', pass: 'passed', idle: 'not started' }
const GLYPH = { pass: '✓', fail: '✕', skip: '✕', run: '', idle: '', wait: '', you: '‖' }
const ico = (st) => `<span class="ico">${GLYPH[st] ?? ''}</span>`

/** "3m 12s", "21s", "0.5s": a step's wall time. Pure. */
export function wall(ms) {
  if (ms === undefined || ms === null) return ''
  if (ms < 1000) return `${Math.max(0.1, Math.round(ms / 100) / 10)}s`
  const s = Math.round(ms / 1000)
  const m = Math.floor(s / 60)
  return m ? `${m}m ${String(s % 60).padStart(2, '0')}s` : `${s}s`
}

/** "5 min", "3 h", "2 days": how long ago, rounded. Pure. */
export function ago(ms) {
  const m = Math.max(0, Math.round(ms / 60000))
  return m < 60 ? `${m} min` : m < 2880 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} days`
}

const dollars = (n) => (typeof n === 'number' ? `$${n.toFixed(2)}` : '')

// ---------- the state of a ticket ----------

/** The state a ticket column shows as: the colour of its chip and of the status line. */
const COLUMN_ST = { building: 'run', merging: 'run', done: 'pass', blocked: 'wait', ready: 'idle' }

/** A parked ticket needs a person. A waiting one starts by itself when its blockers are done.
 * @param {{ column: string, heldBy?: unknown, openBlockers?: unknown[] }} t */
export const isParked = (t) => t.column === 'blocked' && !!(t.heldBy || !t.openBlockers?.length)
const FAILED_ENDS = new Set(['cap', 'error', 'silence', 'died', 'red'])

/** Every pass of the ticket in one flat list, oldest first. A pass is named "B - P": B counts the
 *  ticket's runs of the agent from 1, P counts the passes inside that run (#ui-board-pipeline). */
export function rowsOf(pipe) {
  return (pipe?.attempts ?? []).flatMap((att) =>
    att.passes.map((ps) => ({ b: att.n, p: ps.pass, label: `${att.n} - ${ps.pass}`, att, ps })),
  )
}

/** The state a step box shows. A red step in a pass that does not count against the retry cap is
 *  grey, with the same cross (#build-retry-cap). */
const boxState = (ps, b) => (b.state === 'fail' && ps.uncounted ? 'skip' : b.state)

/** The state a row's label shows: running, failed, failed but not counted, passed, or not started. */
export function rowState(ps) {
  if (ps.boxes.some((b) => b.state === 'run')) return 'run'
  if (ps.green === false || ps.boxes.some((b) => b.state === 'fail')) return ps.uncounted ? 'skip' : 'fail'
  if (ps.green === true) return 'pass'
  return 'idle'
}

/** The last row, when it is red and nothing runs. */
function lastRed(pipe) {
  const row = rowsOf(pipe).at(-1)
  return row && row.ps.green === false ? row : null
}

/** The sentence and the line under it that say what a ticket is doing (#ui-board-status).
 *  `ref(id)` makes a card link; `tickets` maps a ticket id to its board entry. */
export function statusOf(t, pipe, { ref = (c) => `#${esc(c)}`, tickets = new Map(), now = Date.now() } = {}) {
  const rows = rowsOf(pipe)
  const row = rows.at(-1)
  const since = t.since ? now - Date.parse(t.since) : 0
  const sinceText = t.column === 'building' ? `in building` : `${t.column} ${ago(since)} ago`
  // The reason of the last move (a refused build, a stop) is part of the second line.
  const why = t.reason ? esc(t.reason) : ''
  const out = (st, sent, sub) => ({
    st,
    sent,
    // A done ticket keeps the reason of an earlier move, which no longer holds.
    sub: why && t.column !== 'done' && !sub.includes(why) ? `${sub} ${why}` : sub,
    sinceText,
    building: t.column === 'building',
  })

  if (t.column === 'done') {
    const commit = t.lastMerge?.green && t.lastMerge.commit ? `merged at ${esc(t.lastMerge.commit.slice(0, 8))}` : 'merged'
    return out(
      'pass',
      `Done: ${commit}`,
      rows.length
        ? `${rows.length} pass${rows.length === 1 ? '' : 'es'}. The last pass is green.`
        : `${t.passes} run${t.passes === 1 ? '' : 's'} of the agent.`,
    )
  }
  if (t.column === 'blocked' && t.openBlockers?.length) {
    const parts = t.openBlockers.map((id) => `${esc(id)} is ${blockerWhy(tickets.get(id))}`)
    return out(
      'wait',
      `Blocked by ${t.openBlockers.map(esc).join(', ')}`,
      `${parts.join(' · ')}. This ticket starts when ${t.openBlockers.length === 1 ? 'it is' : 'all are'} done.`,
    )
  }
  if (t.column === 'blocked') {
    return out(
      'you',
      t.heldBy ? `Parked: held by a failed set check: ${esc(t.heldBy)}` : 'Parked: a person must act',
      t.reason ? esc(t.reason) : 'No open blocker is recorded.',
    )
  }
  if (t.column === 'merging') {
    return out(
      'run',
      'Merging into the main line',
      t.lastMerge && !t.lastMerge.green ? 'The last merge try was red.' : 'The merge queue runs the checks on the main line.',
    )
  }
  if (t.column === 'building') {
    if (!row)
      return out(
        t.live ? 'run' : 'wait',
        t.live ? 'Starting: the first pass begins' : 'No session is running',
        t.live ? 'The log has no step for this ticket yet.' : 'The board says building, but no agent process is alive.',
      )
    const running = row.ps.boxes.filter((b) => b.state === 'run').map((b) => b.label.toLowerCase())
    const prev = rows.slice(0, -1).findLast((r) => r.ps.green === false)
    const first = running.length ? `${running.join(' and ')} running` : t.live ? 'between steps' : 'no session is running'
    return out(
      t.live ? 'run' : 'wait',
      `Running ${row.label}: ${first}`,
      prev
        ? `${prev.label} stopped: ${esc(prev.ps.short ?? 'red')}.${running.length > 1 ? ' These steps run together.' : ''}`
        : 'This is the first pass.',
    )
  }
  // ready: a ticket that failed its last run, or one that waits to start.
  const red = lastRed(pipe)
  if (red && (FAILED_ENDS.has(red.att.result) || red.att.result === 'unfinished')) {
    const p = red.ps
    const earlier = rows.slice(0, -1).findLast((r) => r.ps.green === false)
    const cause = p.fail?.cause
      ? `Named cause: ${esc(p.fail.cause.cause)}${p.fail.cause.why ? ` — ${esc(p.fail.cause.why)}` : ''}.`
      : 'No cause is named: nothing ran after it.'
    const gate = p.fail ? `Gate: ${esc(p.fail.gate)}. ${esc(p.fail.why)}. ` : ''
    const capText = red.att.result === 'cap' ? `The agent stopped at its cap${red.att.cap ? ` of ${red.att.cap}` : ''}. ` : ''
    return out(
      'fail',
      `Failed at ${red.label}: ${refsIn(esc(p.short ?? 'red'), ref)}`,
      `${capText}${gate}${cause}${earlier ? ` ${earlier.label} stopped: ${esc(earlier.ps.short ?? 'red')}.` : ''}`,
    )
  }
  if (t.lastEnd && FAILED_ENDS.has(t.lastEnd)) {
    return out('fail', `Failed: the last run ended with ${esc(t.lastEnd)}`, 'The log has no pass for it.')
  }
  return out('idle', 'Ready to start', t.canTrigger ? 'Press the start button on its card.' : 'Nothing has run yet.')
}

/** `#card` text in an already escaped sentence becomes a card link. */
function refsIn(text, ref) {
  return text.replace(/#([A-Za-z0-9][\w-]*)/g, (_, id) => ref(id))
}

function blockerWhy(t) {
  if (!t) return 'not on the board'
  if (t.column === 'building') return `building${t.passes ? `, pass ${t.passes}` : ''}`
  if (t.column === 'ready') return 'queued'
  if (isParked(t)) return 'parked'
  return t.column
}

export const stateOfTicket = (t, pipe) => {
  if (isParked(t)) return 'you'
  return t.column === 'ready' && lastRed(pipe) && FAILED_ENDS.has(lastRed(pipe).att.result) ? 'fail' : (COLUMN_ST[t.column] ?? 'idle')
}

/** The banner above the passes: one sentence, the detail, and the time in the state. */
export function bannerHTML(t, pipe, ctx = {}) {
  const s = statusOf(t, pipe, ctx)
  const since =
    s.building && t.since
      ? `${s.sinceText} <span class="td-since" data-since="${esc(t.since)}">${esc(sinceClock(t.since, ctx.now))}</span>`
      : esc(s.sinceText)
  return `<div class="banner st-${s.st}">${ico(s.st)}<div><div class="sent">${s.sent}</div><div class="sub">${s.sub}</div></div><div class="since">${since}</div></div>`
}

function sinceClock(at, now = Date.now()) {
  const s = Math.max(0, Math.floor((now - Date.parse(at)) / 1000))
  const m = Math.floor(s / 60)
  const pad = (n) => String(n).padStart(2, '0')
  if (s < 60) return `${s}s`
  if (s < 3600) return `${m}m ${pad(s % 60)}s`
  return `${Math.floor(s / 3600)}h ${pad(m % 60)}m`
}

// ---------- the dependency graph ----------

const nodeState = (t) => {
  if (!t) return 'idle'
  if (isParked(t)) return 'you'
  return t.column === 'done' ? 'pass' : t.column === 'building' ? 'run' : 'wait'
}

/** The tickets this one blocks: every ticket whose blockers name it. Pure. */
export const blocksOf = (id, tickets) => [...tickets.values()].filter((x) => !x.archived && x.blockedBy.includes(id)).map((x) => x.id)

/** Blocked by → this ticket → blocks, each with its state (#ui-board-ticket-view). */
export function miniHTML(t, tickets) {
  const node = (id) => {
    const x = tickets.get(id)
    return `<button type="button" class="node st-${nodeState(x)}" data-ticket="${esc(id)}" title="${esc(x ? `${x.title} · ${blockerWhy(x)}` : 'not on the board')}"><span class="dot"></span>${esc(id)}</button>`
  }
  const col = (ids) => (ids.length ? ids.map(node).join('') : '<div class="none">none</div>')
  const blocks = blocksOf(t.id, tickets)
  const why = t.blockedBy.length
    ? `<p class="dim mini-why">${t.blockedBy.map((id) => `${esc(id)}: ${esc(blockerWhy(tickets.get(id)))}`).join(' · ')}</p>`
    : ''
  // The soft order is not a blocker, so it stays out of the graph: one line under it.
  const after = t.after?.length
    ? `<p class="dim mini-why">Builds after, when it can (blocks nothing): ${t.after.map((id) => `${esc(id)}: ${esc(blockerWhy(tickets.get(id)))}`).join(' · ')}</p>`
    : ''
  return `<div class="mini-cap"><span>Blocked by</span><span></span><span></span><span></span><span class="r">Blocks</span></div>
    <div class="mini"><div class="col">${col(t.blockedBy)}</div><div class="arr"></div><div class="me st-${stateOfTicket(t, null)}">${esc(t.id)}</div><div class="arr"></div><div class="col">${col(blocks)}</div></div>${why}${after}`
}

// ---------- the passes ----------

/** The box a pass opens with: its red one, else a running one, else the builder. */
export function boxDefault(pipe, r) {
  const boxes = rowsOf(pipe)[r]?.ps.boxes ?? []
  const b = boxes.find((x) => x.state === 'fail') ?? boxes.find((x) => x.state === 'run')
  return { p: r, k: b?.key ?? 'impl' }
}

/** What a view opens with: the running pass, else the last pass, and in it the box above. */
export function defaultSel(pipe) {
  const rows = rowsOf(pipe)
  if (!rows.length) return null
  const run = rows.findLastIndex((r) => rowState(r.ps) === 'run')
  return boxDefault(pipe, run >= 0 ? run : rows.length - 1)
}

/** The selection kept across a redraw, if its box still exists; else the default. */
export function keepSel(pipe, sel) {
  const box = sel && rowsOf(pipe)[sel.p]?.ps.boxes.find((b) => b.key === sel.k)
  return box ? sel : defaultSel(pipe)
}

/** One flat row of tabs, one per pass of the ticket, oldest first. A tab is named "B - P" and
 *  coloured by the state of its pass. A gap marks the first tab of a new run. */
export function tabsHTML(pipe, sel) {
  const rows = rowsOf(pipe)
  if (!rows.length) return ''
  return `<div class="tabs">${rows
    .map((row, r) => {
      const st = rowState(row.ps)
      const gap = r > 0 && rows[r - 1].b !== row.b ? ' newrun' : ''
      return `<button type="button" class="tab st-${st}${gap}${sel && sel.p === r ? ' on' : ''}" data-row="${r}" title="${ST_WORD[st]}"><span class="d"></span>${esc(row.label)}</button>`
    })
    .join('')}</div>`
}

const boxTime = (b) =>
  b.state === 'run' && b.startedAt ? `<span data-since="${esc(b.startedAt)}">${esc(sinceClock(b.startedAt))}</span>` : esc(wall(b.ms))

/** The selected pass: its stage boxes in columns, with lines between them. The columns come from
 *  the pass itself: the server groups the steps that ran together (#ui-board-pipeline). The lines
 *  are drawn on the page after it lays out (drawLines in ticket-lines.js). */
export function pipelineHTML(pipe, sel) {
  const row = sel ? rowsOf(pipe)[sel.p] : null
  if (!row) return ''
  const ps = row.ps
  const byKey = new Map(ps.boxes.map((b) => [b.key, b]))
  const cols = ps.columns
    .map(
      (c) =>
        `<div class="grp"><div class="ghead">${esc(c.title)}</div>${c.keys
          .map((k) => byKey.get(k))
          .map((b) => {
            const on = sel.k === b.key
            return `<button type="button" class="box st-${boxState(ps, b)}${on ? ' sel' : ''}" data-p="${sel.p}" data-k="${esc(b.key)}" title="${esc(b.label)}${b.state === 'idle' ? ': not started' : ''}"${b.state === 'idle' ? ' tabindex="-1"' : ''}>${ico(boxState(ps, b))}<span class="nm">${esc(b.label)}</span><span class="tm">${boxTime(b)}</span></button>`
          })
          .join('')}</div>`,
    )
    .join('')
  return `<div class="pipe"><div class="lane">${'<svg></svg>'}${cols}</div></div>`
}

/** What a ticket with no recorded step shows in place of the pipeline. */
export function noBuildHTML(t, loaded, failed = false) {
  if (!loaded) return '<div class="tv-empty">Loading…</div>'
  if (failed)
    return '<div class="tv-empty">The server did not return the passes of this ticket. If werk serve started before this view was added, restart it.</div>'
  if (t.column === 'blocked' && t.openBlockers?.length)
    return `<div class="tv-empty">Nothing has run. This ticket waits for ${t.openBlockers.map(esc).join(' and ')}. The passes appear here when it starts.</div>`
  if (t.passes > 0) return '<div class="tv-empty">The log holds no step for this ticket. Its runs were not recorded.</div>'
  return '<div class="tv-empty">Nothing has run.</div>'
}

// ---------- the details of one box ----------

const NOT_RECORDED = (what) => `<p class="dim nr">${esc(what)}: not recorded.</p>`

const sevClass = (s) => ({ CRITICAL: 'major', HIGH: 'major', MEDIUM: 'minor', LOW: 'note' })[String(s).toUpperCase()] ?? 'note'

/** A grader line's name: a card is a link; the other lines have a fixed name. */
function lineName(card, ref) {
  if (/^criterion-(\d+)$/.test(card)) return `Criterion ${card.split('-')[1]}`
  if (card === 'scope-line') return 'Scope'
  if (card === 'unrecorded-decision') return 'Unrecorded decision'
  return ref(card)
}

function implHTML(d) {
  const kv = [
    d.costUsd !== undefined ? `<span>Cost <b>${dollars(d.costUsd)}</b></span>` : '',
    d.turns !== undefined ? `<span>Turns <b>${d.turns}</b></span>` : '',
    d.tokens ? `<span>Output tokens <b>${d.tokens.output}</b></span>` : '',
    d.commit ? `<span>Commit <b>${esc(d.commit.slice(0, 8))}</b></span>` : '',
    d.result ? `<span>Session <b>${esc(d.result)}</b></span>` : '',
  ].join('')
  return `${kv ? `<div class="kv">${kv}</div>` : ''}${d.error ? `<p class="td-red">${esc(d.error)}</p>` : ''}${
    d.causeOfLast
      ? `<p>The builder named the cause of the last failure: <b>${esc(d.causeOfLast.cause)}</b>${d.causeOfLast.why ? ` — ${esc(d.causeOfLast.why)}` : ''}</p>`
      : ''
  }${d.decision ? `<p>A decision pass: ${esc(d.decision)}</p>` : ''}${NOT_RECORDED('The files this pass changed and the builder’s summary')}${d.transcript ? `<p class="dim">Transcript: <code>${esc(d.transcript)}</code></p>` : ''}`
}

function checkHTML(d, b, outputs) {
  const kv = `<div class="kv"><span>Command <b>${esc(d.cmd)}</b></span>${d.code !== undefined ? `<span>Exit code <b class="${d.code ? 'td-red' : ''}">${d.code}</b></span>` : ''}${d.rerun ? '<span>Run <b>twice</b></span>' : ''}</div>`
  if (b.state === 'idle') return kv
  if (!d.outputFile) return `${kv}${NOT_RECORDED('The output of this check')}`
  const out = outputs.get(d.outputFile)
  if (out === undefined || out === 'loading') return `${kv}<p class="dim">Loading the output…</p>`
  if (out === 'error' || out.text === null) return `${kv}${NOT_RECORDED('The output of this check (the file is gone)')}`
  return `${kv}<div class="h4">Output${out.cut ? ` · the last part, ${out.cut} characters cut` : ''}</div><pre class="td-pre">${esc(out.text.trimEnd() || '(no output)')}</pre>`
}

function graderHTML(d, ref) {
  if (!d.lines) return `${d.error ? `<p class="td-red">${esc(d.error)}</p>` : ''}${NOT_RECORDED('The score of each card and its comment')}`
  if (!d.lines.length) return '<p style="margin:0">Nothing to grade.</p>'
  return `<div class="h4">Score per card · gate ${d.gate} of 5</div>${d.lines
    .map((l) => {
      const bad = l.score < d.gate || l.missing
      const c = bad ? 'var(--stale)' : l.score < 5 ? 'var(--open)' : 'var(--decided)'
      return `<div class="score ${bad ? 'st-fail' : 'st-pass'}"><span>${lineName(l.card, ref)}</span><span><b>${l.score}</b> / 5<div class="bar" style="--c:${c}"><i style="width:${(l.score / 5) * 100}%"></i></div></span><span class="gap">${l.gap ? esc(l.gap) : '<span class="dim">no gap named</span>'}${l.regression ? ' <span class="td-red">regression</span>' : ''}${l.missing ? ' <span class="td-red">the reply had no line for it</span>' : ''}</span></div>`
    })
    .join('')}`
}

function reviewHTML(d) {
  if (!d.findings) return `${d.error ? `<p class="td-red">${esc(d.error)}</p>` : ''}${NOT_RECORDED('The findings of this reviewer')}`
  if (!d.findings.length) return `<p style="margin:0">No findings.</p>${d.error ? `<p class="td-red">${esc(d.error)}</p>` : ''}`
  return d.findings
    .map(
      (f) =>
        `<div class="finding"><span class="sev ${sevClass(f.severity)}">${esc(String(f.severity).toLowerCase())}</span>${f.area ? `<b>${esc(f.area)}</b> ` : ''}${esc(f.impact)}${f.file ? ` <code>${esc(f.file)}${f.line ? `:${f.line}` : ''}</code>` : ''}${f.fix ? `<div class="dim fix">Fix: ${esc(f.fix)}</div>` : ''}</div>`,
    )
    .join('')
}

const OUT_LABEL = {
  vacuous: 'left the gate: it passes on the base commit too',
  repeated: 'left the gate: red twice',
  dropped: 'left the gate: the judge found it wrong',
  followup: 'left the gate: a follow-up ticket carries it',
  'not-run': 'not run',
}

function heldoutHTML(d) {
  return d.steps
    .map((s) => {
      const bad = s.result === 'fail'
      const note = s.out
        ? ` <span class="dim">${esc(OUT_LABEL[s.out] ?? s.out)}</span>`
        : s.proven
          ? ' <span class="dim">red on the base commit</span>'
          : ''
      return `<div class="score ${bad ? 'st-fail' : 'st-pass'}"><span>Step ${esc(s.id)}</span><span><b>${esc(s.result)}</b></span><span class="gap">${note}</span></div>`
    })
    .join('')
}

/** The details of the selected box, under the diagram (#ui-board-pipeline). `outputs` maps a
 *  step's output file to `{ text, cut }`, `'loading'`, or `'error'`. */
export function detailHTML(pipe, sel, { ref = (c) => `#${esc(c)}`, outputs = new Map() } = {}) {
  const row = sel ? rowsOf(pipe)[sel.p] : null
  const ps = row?.ps
  const b = ps?.boxes.find((x) => x.key === sel.k)
  if (!b) return ''
  const d = b.detail
  let body = ''
  if (b.state === 'fail' && b.fail) {
    const cause = b.fail.cause
      ? ` · Named cause: <b>${esc(b.fail.cause.cause)}</b>${b.fail.cause.why ? ` — ${esc(b.fail.cause.why)}` : ''}`
      : ' · No cause named: nothing ran after it'
    body += `<div class="cause"><b>Red</b><span>Gate: <b>${esc(b.fail.gate)}</b> · ${esc(b.fail.why)}${cause}</span></div>`
  }
  if (b.state === 'run')
    body += `<p style="margin:0 0 8px">Running for <b data-since="${esc(b.startedAt ?? '')}">${esc(b.startedAt ? sinceClock(b.startedAt) : '')}</b>. The result appears here when the step ends.</p>`
  if (b.state === 'idle') body += `<p class="dim" style="margin:0">${esc(b.note ?? 'Not started: an earlier step was red.')}</p>`
  else if (d?.kind === 'impl') body += implHTML(d)
  else if (d?.kind === 'check') body += checkHTML(d, b, outputs)
  else if (d?.kind === 'grader') body += b.state === 'run' ? '' : graderHTML(d, ref)
  else if (d?.kind === 'review') body += b.state === 'run' ? '' : reviewHTML(d)
  else if (d?.kind === 'heldout') body += heldoutHTML(d)
  if (b.note && b.state !== 'idle') body += `<p class="dim">${esc(b.note)}</p>`
  if (d?.kind === 'impl' && ps.notes.length) body += ps.notes.map((n) => `<p class="dim">${esc(n)}</p>`).join('')
  return `<div class="detail"><div class="dh"><span class="st-${boxState(ps, b)}">${ico(boxState(ps, b))}</span><b>${esc(row.label)} · ${esc(b.label)}</b><span class="dim">${ST_LABEL[boxState(ps, b)]}</span><span class="m">${b.ms !== undefined ? `wall ${esc(wall(b.ms))}` : ''}</span></div><div class="db">${body}</div></div>`
}

/** #build-agent-decisions: the decisions agents made in a build, each drawn like a card of the
 *  map: the rule as its title, the reason under it, the question, and every option weighed with
 *  the chosen one ticked. A decision that became a proposed card links to it. `ticketOf` adds the
 *  ticket's id, for the plan's list of every ticket's decisions. */
export function decisionsHTML(decisions, { ref = (c) => `#${esc(c)}`, ticketOf = false } = {}) {
  if (!decisions?.length) return ''
  return `<div class="agent-decs">${decisions
    .map((d) => {
      // #build-decision-card: the place marks the chosen option; an older record has only its label.
      const isChosen = (o, i) => (Number.isInteger(d.chosenIndex) ? i === d.chosenIndex : o.label === d.chosen)
      const opts = (d.options ?? [])
        .map(
          (o, i) =>
            `<li class="${isChosen(o, i) ? 'chosen' : ''}"><span class="ad-mark">${isChosen(o, i) ? '✓' : '·'}</span> ${esc(o.label)}${o.why ? ` <span class="dim">— ${esc(o.why)}</span>` : ''}</li>`,
        )
        .join('')
      const who = d.by === 'arbiter' ? 'the arbiter' : 'the builder'
      const foot = [
        ticketOf ? esc(d.ticket) : '',
        `by ${who}`,
        d.pass ? `pass ${d.pass}` : '',
        d.card
          ? `${d.amend ? 'in a proposed amend of' : 'proposed as'} ${ref(d.card)}`
          : d.noCard
            ? `no card: ${esc(d.noCard)}`
            : d.superseded !== undefined
              ? 'replaced by a later verdict on the step'
              : d.source === 'dispute'
                ? 'a ruling on a dispute, kept on the board'
                : d.source === 'heldout' && d.blocking
                  ? 'on a held-out step, kept on the board'
                  : 'not on the map yet',
      ]
        .filter(Boolean)
        .join(' · ')
      const asks = d.blocking && d.superseded === undefined
      return `<div class="agent-dec${asks ? ' blocking' : ''}">
        <div class="ad-title">${asks ? '<span class="ad-q">question for you</span> ' : ''}${esc(d.rule)}</div>
        ${d.reason ? `<div class="ad-why">${esc(d.reason)}</div>` : ''}
        <div class="ad-question"><span class="dim">It answers:</span> ${esc(d.question)}</div>
        ${opts ? `<ul class="ad-opts">${opts}</ul>` : ''}
        <div class="ad-foot dim">${foot}</div>
      </div>`
    })
    .join('')}</div>`
}

// ---------- the report (#ui-board-report) ----------

/** The newest pass that wrote a report, in any build: its folder and its tab label. */
export function reportOf(pipe) {
  const row = rowsOf(pipe).findLast((r) => r.ps.report)
  return row ? { dir: row.ps.report, label: row.label } : null
}

/** The address of one artifact of a report. `base` is the project's address prefix: an image's
 *  address does not pass through the page's scoped fetch. */
export const reportFileUrl = (id, dir, name, base = '') =>
  `${base}/api/ticket/report-file?id=${encodeURIComponent(id)}&dir=${encodeURIComponent(dir)}&name=${encodeURIComponent(name)}`

const VIDEO = /\.(?:mp4|webm|mov)$/i
const IMAGE = /\.(?:png|jpe?g|gif|webp)$/i

/** A link of the report to a file of its folder, by its name alone or after "./". */
const ownName = (href, files) => {
  const name = href.replace(/^\.\//, '')
  return files.includes(name) ? name : null
}

/** The report's text with each link to a file of its folder pointed at the artifact route, and a
 *  recording linked as an image played in place. Returns the HTML and the files it links. */
export function reportBody(text, { id, dir, files, base = '', render = (s) => esc(s) }) {
  const linked = new Set()
  const pointed = String(text ?? '').replace(/(!?\[[^\]]*\])\(([^)\s]+)\)/g, (whole, label, href) => {
    const name = ownName(href, files)
    if (!name) return whole
    linked.add(name)
    // A recording plays in place, whether the text links it as an image or as a plain link.
    const shown = VIDEO.test(name) && !label.startsWith('!') ? `!${label}` : label
    return `${shown}(${reportFileUrl(id, dir, name, base)})`
  })
  const html = render(pointed).replace(/<img src="([^"]*)" alt="([^"]*)"[^>]*>/g, (whole, src, alt) => {
    const name = new URLSearchParams(src.replace(/&amp;/g, '&').split('?')[1] ?? '').get('name') ?? ''
    return VIDEO.test(name) ? `<video controls preload="metadata" src="${src}" title="${alt}"></video>` : whole
  })
  return { html, linked }
}

/** One artifact that the text does not link: an image, a recording, or a plain link. */
function artifactHTML(url, name) {
  const caption = `<figcaption>${esc(name)}</figcaption>`
  if (IMAGE.test(name)) return `<figure><img src="${url}" alt="${esc(name)}" loading="lazy">${caption}</figure>`
  if (VIDEO.test(name)) return `<figure><video controls preload="metadata" src="${url}"></video>${caption}</figure>`
  return `<a href="${url}" target="_blank" rel="noreferrer">${esc(name)}</a>`
}

/** The report section under the pass details. `loaded` is what the report route sent for
 *  `rep.dir`: undefined while it loads, 'error' when it failed. `render` turns Markdown into HTML;
 *  `base` is the project's address prefix. */
export function reportHTML(id, rep, loaded, { render = (s) => esc(s), base = '' } = {}) {
  const wrap = (inner) => `<div class="tv-report">${inner}</div>`
  if (!rep) return wrap('<p class="dim nr">Report: no pass has written one yet.</p>')
  const head = `<div class="h4">Report · ${esc(rep.label)}</div>`
  if (loaded === undefined) return wrap(`${head}<p class="dim">Loading the report…</p>`)
  if (loaded === 'error' || loaded.text === null) return wrap(`${head}${NOT_RECORDED('The report (the file is gone)')}`)
  const { html, linked } = reportBody(loaded.text, { id, dir: rep.dir, files: loaded.files, base, render })
  const rest = loaded.files.filter((f) => !linked.has(f)).map((f) => artifactHTML(esc(reportFileUrl(id, rep.dir, f, base)), f))
  return wrap(`${head}<div class="tv-report-body">${html}</div>${rest.length ? `<div class="tv-artifacts">${rest.join('')}</div>` : ''}`)
}

/** The whole section: the tabs, the selected pass, then the details of the selected box. */
export function buildHTML(t, pipe, state, ctx = {}) {
  if (!rowsOf(pipe).length) return noBuildHTML(t, !!pipe, !!pipe?.error)
  const rep = reportOf(pipe)
  return `${tabsHTML(pipe, state.sel)}${pipelineHTML(pipe, state.sel)}${detailHTML(pipe, state.sel, ctx)}${reportHTML(t.id, rep, rep ? ctx.reports?.get(rep.dir) : undefined, ctx)}`
}
