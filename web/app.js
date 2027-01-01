// One view = one node. The same layout renders the root, a leaf, and a source.

// First: it scopes every /api request of this page to the project in the address.
import { BASE, projectKey } from './project.js'
import { createAskBar } from './ask-bar.js'
import { initProjects, refreshProjects } from './projects.js'
import { cardHref, cardLinks, cardOfHref, HOME, HOW, md, mdInline, WHAT } from './md.js'
import { mapOffers, nextOffers } from './next-offers.js'
import { shortName, shownInAssistant, shownTasks } from './assistant-view.js'
import { proposerTold } from './proposer-told.js'
import { createTopicFilter } from './topic-filter.js'
import { stripTopic } from './topics.js'
import { topicOfStream } from './topic-blocks.js'
import { paintTopicBlocks, setTopic } from './topic-paint.js'
import { changeShare, changedCriteria, renderInlineDiff, renderOpsMarkdown, resultBlocks } from './diff.js'
import {
  initBoard,
  mountBoard,
  onPlanLog,
  onTicketLog,
  openPlan,
  redrawDrawer,
  refreshBoard,
  restartSubtree,
  resumeSubtree,
  showTicket,
  unmountBoard,
} from './board.js'
import { flowRoute, flowScope, initFlow, mountFlow, refreshFlow, setFlowRoute, unmountFlow } from './flow.js'
import { flowPath, readFlow } from './flow-route.js'
import { createChatHistory } from './chat-history.js'
import { canvasFocus, initGraphCanvas, mountGraphCanvas, refreshGraphCanvas, selectCanvasCard, unmountGraphCanvas } from './graph-canvas.js'
import { graphTreeFocus, initGraphTree, mountGraphTree, refreshGraphTree, selectGraphCard, unmountGraphTree } from './graph-tree.js'
import { initMeasure, mountMeasure, refreshMeasure, unmountMeasure } from './measure.js'

// #proj-many: with no project that opens in the address, there is no map to start. The
// page in place of the map is the whole page, so the rest of this module never runs.
if (!(await initProjects())) await new Promise(() => {})

let G = null
/** #ui-header-index: id -> title of every card, read in one small request. It reaches the page
 *  before the whole map does, so a card page can name its card while the map still loads. */
let headerIndex = null
fetch('/api/index')
  .then((r) => r.json())
  .then((d) => {
    headerIndex = new Map(d.nodes.map((n) => [n.id, n.title]))
    if (!G) paintLoadingCard()
  })
  .catch(() => {})

// ---------- routes ----------
// #ui-routes: each view has its own address. `/map/<id>` and `/flow/<id>` carry a card, the
// other views carry none. A Flow tab adds its name and its filters (flow-route.js). Back and
// Forward walk these addresses.
const VIEWS = ['map', 'graph', 'diagram', 'board', 'flow', 'measure']
/** The card open on the map. It outlives a switch to another view. */
let mapCard = HOME
/** Subtrees with a running plan (#ui-board-plan). */
let livePlans = new Set()
/** Stale cards a live reviewer is reading (#map-review-live). */
let liveReviews = new Set()

/** A malformed escape such as `%` is kept as typed: the page then says no such card exists. */
function decodeId(s) {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

function parseRoute() {
  // #ui-routes: the address starts with the project, `/p/<name>`. The view and card follow.
  const [, v = '', id = '', nn = ''] = location.pathname.slice(BASE.length).split('/')
  // A bare map address is the home (#ui-home). A bare Flow address is the whole map.
  // #ui-flow-tabs-address: a Flow address names a tab, a scope and the tab's filters.
  const view = VIEWS.includes(v) ? v : null
  // #ui-board-address: an open ticket adds its subtree id and number to the board's address.
  const ticket = view === 'board' && id && nn ? `${decodeId(id)}/${decodeId(nn)}` : null
  const flow = view === 'flow' ? readFlow(decodeId(id), location.search) : null
  return { view, id: flow ? flow.scope : (view !== 'board' && decodeId(id)) || HOME, ticket, flow }
}
const routeView = () => parseRoute().view ?? 'map'
// #ui-routes: the id is URL-encoded, so any id makes a valid address.
const bare = (view, id) => id === HOME || view !== 'map'
const pathFor = (view, id = HOME) => BASE + (bare(view, id) ? `/${view}` : `/${view}/${encodeURIComponent(id)}`)
/** The address of a Flow tab with its scope and filters. */
const flowAddress = (route) => BASE + flowPath(route)
/** #ui-board-address: the board with one ticket open, or with none. */
function ticketPath(ticket) {
  if (!ticket) return pathFor('board')
  const cut = ticket.lastIndexOf('/')
  return `${pathFor('board')}/${encodeURIComponent(ticket.slice(0, cut))}/${encodeURIComponent(ticket.slice(cut + 1))}`
}
/** The card the chat's next message carries: the Flow scope in Flow, else the map card. */
const chatCard = () => (routeView() === 'flow' ? flowScope() : mapCard)

function navigate(path, { replace = false } = {}) {
  if (path === location.pathname + location.search) return applyRoute()
  history[replace ? 'replaceState' : 'pushState'](null, '', path)
  applyRoute()
}

// An old address `/#id`, or a `#id` link opened in a new tab, lands on the map card.
const startHash = decodeId(location.hash.slice(1))
if (startHash) history.replaceState(null, '', pathFor('map', startHash))
else if (!parseRoute().view) {
  const v = localStorage.getItem(projectKey('werk-view'))
  // The last place on the map, kept once for each project — #ui-tabs. A project
  // with no stored place opens the home.
  const place = localStorage.getItem(projectKey('werk-place'))
  const mapPath = pathFor('map')
  const onMap = !VIEWS.includes(v) || v === 'map'
  history.replaceState(
    null,
    '',
    onMap && place && (place === mapPath || place.startsWith(`${mapPath}/`)) ? place : pathFor(VIEWS.includes(v) ? v : 'map'),
  )
}
/** Did the first address name a map card? Then it wins over the active tab's position. */
const startedOnCard = parseRoute().view === 'map' && parseRoute().id !== HOME

const el = (id) => document.getElementById(id)
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])

const node = (id) => G.byId.get(id)
/**
 * Is this id a card on the map? Only a real id becomes a link, so a click always lands
 * somewhere. The chat pane renders before the graph arrives, hence the guard on G.
 */
const knows = (id) => Boolean(G?.byId.has(id))
/** An excerpt has no title. Its first line of text is the title. */
const titleHTML = (t) => esc(t).replace(/`([^`]+)`/g, '<code>$1</code>')
const titleOf = (n) => n?.title || n?.context || (n?.text ?? '').slice(0, 90) || n?.id || '(untitled)'
/**
 * Edges as the map draws them: live ones, plus the held ones hanging off a ghost card.
 * Nothing is derived from a held edge — see fold.ts — but a proposed card has to be
 * reachable, or it is a card nobody can accept. #map-ghost.
 */
const allEdges = () => (G.ghostEdges?.length ? G.edges.concat(G.ghostEdges) : G.edges)
const out = (id, type) =>
  allEdges()
    .filter((e) => e.from === id && e.type === type)
    .map((e) => e.to)
const inc = (id, type) =>
  allEdges()
    .filter((e) => e.to === id && e.type === type)
    .map((e) => e.from)
/** A depends_on link's reason — #map-depends. Older links have none. */
const linkWhy = (from, to) =>
  allEdges().find((e) => e.from === from && e.to === to && e.type === 'depends_on')?.why ?? 'No reason recorded.'

/** A ghost sorts last among siblings: the real map first, then what is waiting on you. */
const children = (id) => inc(id, 'refines').sort((a, b) => Number(isGhost(a)) - Number(isGhost(b)))
const parent = (id) => out(id, 'refines')[0]
const isGhost = (id) => G.proposed.has(id)

function ancestors(id) {
  const chain = []
  let p = parent(id)
  const seen = new Set([id])
  while (p && !seen.has(p)) {
    chain.unshift(p)
    seen.add(p)
    p = parent(p)
  }
  return chain
}

/**
 * The rollup for one card, over its refines subtree.
 *
 * Computed on the server by deriveRollup and read from the graph. The browser used to
 * walk the tree itself, with a different definition: it left the card out and it had no
 * unchallenged count. Two answers to one question is one answer too many.
 */
const rollup = (id) => G.rollup?.[id]

/** How many cards one ✕ would take: this card, plus its refines subtree. #map-remove. */
const subtreeSize = (id) => rollup(id)?.cards ?? 1

/**
 * The bar. Widths only, no numbers: it says how much, not how many.
 * The three statuses add up to the card count. Staleness is a separate axis and would
 * double-count here, so it stays in the line and the alarm.
 *
 * Postponed is the one exception, and only a texture, not a segment: a postponed card keeps
 * its real status width (open stays open), but the postponed slice of it is hatched grey
 * instead of solid status color, so a deliberately-parked card stops reading as an
 * active nudge. This does not add a segment, so widths still sum to `cards` — see
 * #ui-marks for why a real fourth segment is off the table.
 */
function rollupBar(r) {
  if (!r || r.cards < 2) return ''
  const bars = [
    ['decided', r.decided, r.decidedPostponed],
    ['open', r.open, r.openPostponed],
    ['proto', r.proto, r.protoPostponed],
  ]
    .filter(([, n]) => n > 0)
    .map(([k, n, nPostponed]) => {
      const active = n - nPostponed
      const activeBar = active > 0 ? `<i style="flex:${active};background-color:var(--${k})" title="${active} ${k}"></i>` : ''
      const postponedBar =
        nPostponed > 0
          ? `<i class="bar-postponed" style="flex:${nPostponed};background-color:var(--${k})" title="${nPostponed} ${k}, postponed"></i>`
          : ''
      return activeBar + postponedBar
    })
    .join('')
  return bars ? `<div class="rollup">${bars}</div>` : ''
}

/**
 * The same rollup as a line of numbers. The bar shows the shape of a branch; this says
 * what is left in it. A count of zero is left out, so what you read is what is open.
 *
 * decided/open/proto partition the subtree and use a filled dot. unchallenged and stale
 * cut across status — an unchallenged card is decided by definition, a stale one still
 * is too — so they ride the same line but with a hollow ring: same row, same order
 * (icon, then text), but a different mark for "this is a flag, not a state".
 */
function rollupLine(r, label, compact = false) {
  if (!r || r.cards < 2) return ''
  // Compact: the total, then a dot and a number per status or flag. Words move to titles.
  const word = (k) => (compact ? '' : ` ${k}`)
  const status = [
    ['open', r.open],
    ['proto', r.proto],
    ['decided', r.decided],
  ]
    .filter(([, n]) => n > 0)
    .map(([k, n]) => `<span title="${n} ${k}"><i class="dot ${k}"></i>${n}${word(k)}</span>`)
  const flags = []
  if (r.unchallenged > 0 && r.decided > 0) {
    flags.push(
      `<span title="${r.unchallenged} of ${r.decided} decisions were stated unchallenged: no option weighed">` +
        `<i class="ring unchallenged"></i>${r.unchallenged}${word('unchallenged')}</span>`,
    )
  }
  if (r.stale > 0) flags.push(`<span title="${r.stale} stale"><i class="ring stale"></i>${r.stale}${word('stale')}</span>`)
  if (r.postponed > 0) {
    flags.push(`<span title="${r.postponed} postponed, not stale"><i class="ring postponed"></i>${r.postponed}${word('postponed')}</span>`)
  }
  // The label matters. Without it the line reads as a statement about the card you are
  // on, and "1 decided" next to a proto card looks like a contradiction.
  const total = compact
    ? `<span class="total" title="${esc(label.replace(/,$/, ''))}: ${r.cards} cards">${r.cards}</span>`
    : `<span class="total">${esc(label)} ${r.cards} cards</span>`
  return `<div class="rollup-line${compact ? ' compact' : ''}">${total}${[...status, ...flags].join('')}</div>`
}

function classOf(id) {
  const n = node(id)
  if (!n) return ''
  const parts = [n.kind === 'card' ? (n.status ?? 'open') : n.kind]
  if (G.stale.has(id)) parts.push('is-stale')
  // The postponed card itself carries the mark too, not only the cards downstream of it.
  else if (G.postponed.has(id) || G.postponedOrigins.has(id)) parts.push('is-postponed')
  // A ghost (a new card) gets a blue border and a blue background. A pending *edit* on a
  // real card gets the blue border only. See #align-diff-look.
  if (n.proposed) parts.push('is-ghost')
  return parts.join(' ')
}

function cardHTML(id) {
  const n = node(id)
  if (!n) return `<button class="card" disabled><h3>missing node ${esc(id)}</h3></button>`
  const counts = rollup(id)
  const kidCount = children(id).length
  const evidence = out(id, 'supported_by').length
  const meta = [`<span>#${esc(id)}</span>`]
  // The same badge as the hero: blue for a proposed card or edit, red for a pending removal.
  if (n.proposed) meta.push('<span class="tag ghost">proposed</span>')
  else if (n.pending) meta.push(`<span class="tag pending${n.pending.remove ? ' removing' : ''}">proposed</span>`)
  if (livePlans.has(id))
    meta.push(`<span class="planning" title="A plan of this subtree is running"><span class="pulse"></span>planning</span>`)
  if (kidCount) meta.push(`<span>${kidCount} below</span>`)
  if (evidence) meta.push(`<span>${evidence} evidence</span>`)
  if (n.who) {
    const label = n.who === 'prototype' ? 'build it first' : n.who === 'you' ? 'you decide' : 'I decide'
    // The ring sits next to the who label, not the corner: it marks the author's own
    // statement that no option was weighed (#map-contract).
    const ring = G.unchallenged.has(id) ? '<i class="ring unchallenged" title="Stated unchallenged: no option was weighed"></i>' : ''
    meta.push(`<span>${esc(label)}${ring}</span>`)
  }
  return `<button class="card ${classOf(id)}" data-go="${esc(id)}">
    <h3>${titleHTML(titleOf(n))}</h3>
    ${n.why || n.finding ? `<p>${mdInline(n.why ?? n.finding)}</p>` : ''}
    ${meta.length ? `<div class="meta">${meta.join('')}</div>` : ''}
    ${rollupBar(counts)}
  </button>`
}

/** `sub` replaces the line under the title — a depends_on row shows the link's own reason
 *  there, not the other card's why. #map-depends. */
function rowsHTML(ids, label, sub, held) {
  return ids
    .map((id) => {
      const n = node(id)
      if (!n) return ''
      const small = sub ? sub(id) : (n.finding ?? n.why ?? n.why_not)
      return `<button class="row" data-go="${esc(id)}">
        <span class="k">${esc(label(n))}</span>
        <span class="t"><span class="rid">#${esc(id)}</span> ${titleHTML(titleOf(n))}${held?.(id) ? ' <span class="tag pending" title="Held until the proposed end is accepted">pending</span>' : ''}${small ? `<small>${esc(small)}</small>` : ''}</span>
      </button>`
    })
    .join('')
}

/** A staged, not-yet-accepted change replaces the plain body — see #map-proposal. The
 *  card gets a blue border (`.hero.pending`, in style.css) and the changes show as blue
 *  inline marks, instead of the old text next to a separate boxed "proposed" panel:
 *  one card, one state, blue means "this is a proposal." A new card also gets a blue
 *  background (`.hero.is-ghost`) — #align-diff-look. The accept icon next to locate-btns calls `werk accept`
 *  directly (`/api/change/accept`) so a click replaces typing the word. Discard has
 *  no button — that path goes through the agent, by telling it what's wrong. */
/** A proposed title or why line, as an inline diff against the current text. Same marks as
 *  the body: added gets a background, removed gets a background and a strikethrough. */
function inlineDiffHTML(oldText, newText) {
  const html = md(renderInlineDiff(oldText, newText), knows)
  // A one-paragraph result goes inline (it sits in an h1 too); several paragraphs stay as blocks.
  return /<p>[\s\S]*<p>/.test(html) ? html : html.replace(/^<p>([\s\S]*)<\/p>$/, '$1')
}

/** How a pending edit is read: the card as it is, the marks, or the text the card will have after the accept.
 *  The reader's pick holds per card; without one, a proposal that changes at least half of
 *  its words opens on the after text, because that many marks no longer show what moved. */
const diffViews = new Map()
function diffViewOf(id, n) {
  const p = n.pending
  const share = changeShare(p.ops ?? [], [
    ...(p.title !== undefined ? [[titleOf(n), p.title]] : []),
    ...(p.why !== undefined ? [[n.why ?? '', p.why]] : []),
  ])
  return diffViews.get(id) ?? (share >= 0.5 ? 'after' : 'changes')
}

/** The switch between the two readings. A proposed removal and a new card have no diff to switch. */
function diffSwitchHTML(id, n) {
  if (!n.pending || n.pending.remove) return ''
  const view = diffViewOf(id, n)
  const button = (v, label) =>
    `<button type="button" data-diff-view="${v}" data-diff-id="${esc(id)}" aria-pressed="${v === view}">${label}</button>`
  return `<div class="diff-switch" role="group" aria-label="How to show the proposed change">${button('before', 'Before')}${button('changes', 'Changes')}${button('after', 'After')}</div>`
}

/** The after reading of the body: each changed block has a bar in the margin, and a run of
 *  removed blocks is one line that opens to show them struck through. */
function resultBodyHTML(ops) {
  return resultBlocks(ops)
    .map((b) => {
      if (b.kind === 'same') return md(b.text, knows)
      if (b.kind === 'changed') return `<div class="chg">${md(b.text, knows)}</div>`
      const gone = md(renderOpsMarkdown(b.olds.map((old) => ({ tag: 'removed', old }))), knows)
      return `<details class="removed-blocks"><summary>${b.olds.length} ${b.olds.length === 1 ? 'block' : 'blocks'} removed</summary>${gone}</details>`
    })
    .join('')
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-diff-view]')
  if (!b) return
  diffViews.set(b.dataset.diffId, b.dataset.diffView)
  render()
})

function pendingHTML(id, n) {
  // A proposed removal keeps the body as it is: the ✓ takes the whole card out — #map-remove.
  if (n.pending.remove) {
    const what = n.pending.reparent ? 'Its child cards move up one level.' : 'Its refines subtree, options and excerpts go with it.'
    return `<p class="why">Proposed: remove this card. ${what} The ✓ removes it.</p>${n.body ? `<div class="body">${md(n.body, knows)}</div>` : ''}`
  }
  const rejected = (n.pending.rejected ?? [])
    .map((r) => `<p class="why">Rejected — ${esc(r.reason)}: “${esc(r.op.old ?? '')}”</p>`)
    .join('')
  // A title- or why-only proposal has no body ops: the body is unchanged, so show it as is.
  const view = diffViewOf(id, n)
  const ops = n.pending.ops ?? []
  const diff =
    ops.length && view !== 'before'
      ? view === 'after'
        ? resultBodyHTML(ops)
        : md(renderOpsMarkdown(ops), knows)
      : n.body
        ? md(n.body, knows)
        : ''
  return `${rejected}<div class="body">${diff}</div>`
}

/**
 * The kill criteria — #ui-kill-rows. A section right after the hero, one two-line row per
 * criterion: state, trigger and fallback on line 1, the criterion in plain words on line 2.
 * Fired takes the stale red, unmonitored the postponed grey. A decided card with none on
 * record takes the unchallenged ring. An open card shows what #map-kill will offer.
 * A proposed criterion reads like the rest of its proposal: Before, Changes or After.
 */
function killHTML(id, n) {
  if (n.kind !== 'card') return ''
  const kill = n.kill ?? []
  const change = n.pending?.kill
  const view = change ? diffViewOf(id, n) : null
  // Each row with its part in the proposal: '' stays, 'new' comes with the accept, 'old' goes.
  let shown = kill.map((c) => [c, ''])
  if (change && view !== 'before') {
    const after = changedCriteria(kill, change)
    const at = after.length > kill.length ? kill.length : change.replaces
    shown = after.map((c, i) => [c, i === at ? 'new' : ''])
    if (view === 'changes' && kill[at]) shown.splice(at, 0, [kill[at], 'old'])
  }
  const b = (x) => `<b>${esc(x)}</b>`
  const words = (c) => {
    if (c.form === 'metric') {
      return `${b(c.source)} · ${esc(c.metric)} ${b(c.threshold)} over ${b(c.window)}${c.minSample ? `, min sample ${b(c.minSample)}` : ''}`
    }
    if (c.form === 'manual') return `${b('Manual test')} · ${esc(c.text)}`
    if (c.form === 'no-metric') return `${b('No metric')}, because ${esc(c.text)}`
    return b('Revisit at any time')
  }
  if (!shown.length) {
    const open = n.status !== 'decided'
    if (!open) {
      return section(
        'Kill criteria',
        `<div class="depwhy-list"><div class="depwhy kill unch"><div class="k"><i class="ring unchallenged"></i><span class="kc">No kill criterion. Nothing says when to revisit this decision.</span></div>
          <div class="t">Record one with <code>werk kill ${esc(id)}</code>.</div></div></div>`,
      )
    }
    const drafts = [
      ['metric', 'A metric: a data source, what is measured, a threshold, a window.'],
      ['manual', 'A test you run yourself, and what failing it looks like.'],
      ['no-metric', 'No metric, and the reason: unclear, cheap, slow, values, or constraint.'],
      ['revisit', 'Revisit at any time.'],
    ]
    return section(
      'Kill criteria',
      `<div class="depwhy-list">${drafts
        .map(
          ([
            form,
            text,
          ]) => `<div class="depwhy kill draft"><div class="l1"><span class="tag">suggested</span><span class="tag kind">${form}</span></div>
            <div class="l2"><span class="kc">${esc(text)}</span></div></div>`,
        )
        .join('')}</div>`,
    )
  }
  const rows = shown.map(([c, part]) => {
    const proposed = part === 'new'
    const flagged = proposed ? '' : c.state === 'fired' ? 'stale' : c.state === 'unmonitored' ? 'postponed' : ''
    const state = proposed
      ? '<span class="tag pending">proposed</span>'
      : `<span class="tag ${c.state === 'fired' ? 'fired' : flagged}">${esc(c.state)}</span>`
    const marked =
      view !== 'changes' || !part ? words(c) : part === 'new' ? `<mark>${words(c)}</mark>` : `<mark><del>${words(c)}</del></mark>`
    const trigger = c.trigger === 'date' ? `review ${esc(c.reviewDate ?? '')}` : c.trigger === 'none' ? 'not tracked' : esc(c.trigger)
    const fb =
      c.fallback && knows(c.fallback)
        ? `<span class="sp"><a class="ref" href="${esc(cardHref(c.fallback))}">→ #${esc(c.fallback)}</a></span>`
        : ''
    return `<div class="depwhy kill ${flagged}${part ? ' chg' : ''}">
      <div class="l1"><i class="ring ${flagged}"></i>${state}<span class="tag kind">${trigger}</span>${fb}</div>
      <div class="l2"><span class="kc">${marked}</span></div>
      ${c.detail ? `<div class="t">${esc(c.detail)}</div>` : ''}
    </div>`
  })
  return section('Kill criteria', `<div class="depwhy-list">${rows.join('')}</div>`)
}

function section(title, html) {
  return html ? `<section><h2>${esc(title)}</h2>${html}</section>` : ''
}

/**
 * Why THIS card is flagged — #map-marks. The mark says a reopen reached here; this
 * says which reopen, how far away, and along which depends_on hops. Without it a card four
 * hops downstream just turns red, and nothing on the card names the cause.
 *
 * The born-after line is the important one. Seven of the nine marks on the map at the time
 * this was written were cards created after the reopen they inherit — a mark that says "new",
 * not "was true, may now be wrong". #map-marks decided not to prevent that, because
 * creation-time is no proof the author read the correction. So it is labelled instead.
 */
function flagWhyHTML(id) {
  const traces = G.flagWhy?.[id] ?? []
  if (!traces.length) return ''
  const rows = traces.map((t) => {
    const direct = t.via.length <= 1
    // #map-depends: one line per hop with its reason, so the reader can see where the
    // chain stops mattering to this card.
    const chain = t.via
      .map(
        (v, i) =>
          `<li><a class="ref" href="${esc(cardHref(i === 0 ? id : t.via[i - 1]))}">#${esc(i === 0 ? id : t.via[i - 1])}</a> →
            <a class="ref" href="${esc(cardHref(v))}">#${esc(v)}</a>: ${
              t.whys?.[i] ? cardLinks(esc(t.whys[i]), knows) : '<i>no reason recorded</i>'
            }</li>`,
      )
      .join('')
    const hops = `${direct ? 'a direct dependency' : `${t.via.length} depends_on hops away`}:<ul class="hops">${chain}</ul>`
    return `<div class="depwhy ${esc(t.kind)}">
      <div class="k"><i class="ring ${esc(t.kind)}"></i><button class="tag id" data-go="${esc(t.origin)}">#${esc(t.origin)}</button>
        was ${esc(t.reason)} on ${esc(t.at.slice(0, 10))}</div>
      <div class="t">${t.why ? `${cardLinks(esc(t.why), knows)}<br>` : ''}${hops}</div>
      <div class="t">This card's link predates the reopen, so its content really was written against
        the old decision. Re-read it before clearing with <code>werk rederive ${esc(id)}</code>.</div>
    </div>`
  })
  const kind = G.stale.has(id) ? 'stale' : 'postponed'
  return `<section><h2>Why this card is ${kind === 'postponed' ? 'paused' : kind}</h2><div class="depwhy-list">${rows.join('')}</div></section>`
}

/**
 * Why a dependency is flagged, for the depends_on targets that are stale or postponed.
 * `status: open` alone never causes this — only a reopened event does. So this spells out
 * the reopen itself: reason, date, why. If the target was not reopened directly, it is only
 * stale by transitivity, and there is nothing to show here but where to look next.
 */
function flaggedDependsOnHTML(id) {
  // The target itself may be the origin of a reopen (never in stale/postponed — those hold only
  // its dependents), or only flagged because something further upstream was reopened.
  const rows = out(id, 'depends_on')
    .filter((d) => G.reopens[d] || G.stale.has(d) || G.postponed.has(d))
    .map((d) => {
      const r = G.reopens[d]
      const flagged = r ? (r.reason === 'postponed' ? 'postponed' : 'stale') : G.stale.has(d) ? 'stale' : 'postponed'
      const detail = r
        ? `${esc(r.reason)} on ${esc(r.at.slice(0, 10))}${r.why ? ` — ${cardLinks(esc(r.why), knows)}` : ''}`
        : `flagged from a reopen further upstream — open <a class="ref" href="${esc(cardHref(d))}">#${esc(d)}</a> to trace it`
      return `<div class="depwhy ${flagged}">
        <div class="k"><i class="ring ${flagged}"></i><button class="tag id" data-go="${esc(d)}">#${esc(d)}</button> ${titleHTML(titleOf(node(d)))}</div>
        <div class="t">${detail}</div>
      </div>`
    })
  return rows.length ? `<section><h2>Why a dependency is flagged</h2><div class="depwhy-list">${rows.join('')}</div></section>` : ''
}

/** #agents-build-rule-titles: the two top cards of every map, the root of the requirements and the
 *  card that holds the build rules. Neither has a parent, so neither has ✕ or ▶. */
const TOPS = [
  { id: WHAT, label: 'What', note: 'requirements: what the product does' },
  { id: HOW, label: 'How', note: 'build rules: how this project is built' },
]
const isTop = (id) => TOPS.some((t) => t.id === id)

/** The rollup of both top cards' trees, summed field by field: the whole map. */
function homeRollup() {
  const sum = {}
  for (const r of TOPS.map((t) => rollup(t.id)).filter(Boolean)) {
    for (const [k, v] of Object.entries(r)) if (typeof v === 'number') sum[k] = (sum[k] ?? 0) + v
  }
  return sum.cards ? sum : undefined
}

/** One column of the home: a top card's title, why and counts, then its children. A map
 *  without the card shows the column's label and says the card is missing. */
function homeColumnHTML({ id, label, note }) {
  const n = node(id)
  const head = `<div class="home-label"><b>${label}</b> ${esc(note)}${n ? ` <span class="tag id">#${esc(id)}</span>` : ''}</div>`
  if (!n)
    return `<div class="home-col"><div class="hero home-top">${head}<p class="why">This map has no #${esc(id)} card yet.</p></div></div>`
  const kids = children(id)
  return `<div class="home-col">
    <button type="button" class="hero home-top ${classOf(id)}" data-go="${esc(id)}" title="Open this card">
      ${head}
      <h2>${titleHTML(titleOf(n))}</h2>
      ${n.why ? `<p class="why">${esc(n.why)}</p>` : ''}
      ${rollupBar(rollup(id))}
      ${rollupLine(rollup(id), 'this tree,')}
    </button>
    ${section(`${kids.length} below`, kids.length ? `<div class="grid">${kids.map(cardHTML).join('')}</div>` : '')}
  </div>`
}

/** #ui-home: the home has no single card on top. Two columns of equal width show both
 *  top cards and their children, so both trees are on the first screen. */
function renderHome() {
  el('crumbs').innerHTML = `<div class="crumbs-row"><span class="crumb now">Home</span></div>`
  el('counts').innerHTML = rollupLine(homeRollup(), 'whole map,', true)
  el('alarms').innerHTML = ''
  el('hero').innerHTML = ''
  el('sections').innerHTML = `<div class="home">${TOPS.map(homeColumnHTML).join('')}</div>`
  document.title = 'Home — werk'
  renderContext()
  paintRunningCards()
}

// ---------- #ui-card-page-empty ----------
const STARTER_TEXT = 'Propose the first decisions under this card'
function emptyPanelHTML() {
  return `<section class="empty-panel" data-empty-panel>
    <h2>Nothing under this card yet</h2>
    <p>Ask the agent to propose the first decisions. The message waits in the chat for you to edit and send.</p>
    <button type="button" class="empty-btn" data-starter>${esc(STARTER_TEXT)}</button>
  </section>`
}
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-starter]')) fillComposer(STARTER_TEXT)
})

// ---------- #ui-card-page-notfound ----------
/** The date of a removal: "3 Nov", and the year too when it is not this year. */
function removedOn(at) {
  const d = new Date(at)
  if (Number.isNaN(d.getTime())) return ''
  const sameYear = d.getFullYear() === new Date().getFullYear()
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) })
}

/** Edit distance between two ids, to find the cards with the nearest ids. */
function editDistance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    row = next
  }
  return row[b.length]
}

/** Up to three real cards whose ids are nearest to the one typed, nearest first. An id too far
 *  from the typed one is no help, so it is left out. */
function nearestIds(id) {
  const want = id.toLowerCase()
  const reach = Math.max(2, Math.floor(want.length / 2))
  return [...G.byId.keys()]
    .filter((c) => !isGhost(c))
    .map((c) => ({ c, d: editDistance(want, c.toLowerCase()) }))
    .filter((x) => x.d <= reach)
    .sort((a, b) => a.d - b.d || a.c.localeCompare(b.c))
    .slice(0, 3)
    .map((x) => x.c)
}

/** An address that names no card on the map. The log still holds a removed card, so the page
 *  tells it from an id that never existed. The header and its search stay. */
function renderNotFound(id) {
  el('crumbs').innerHTML =
    `<div class="crumbs-row"><button class="crumb" data-go="${HOME}">Home</button><span class="sep">›</span><span class="crumb now">#${esc(id)}</span></div>`
  el('counts').innerHTML = ''
  el('alarms').innerHTML = ''
  const gone = (G.removed ?? []).find((r) => r.id === id)
  if (gone) {
    const when = removedOn(gone.at)
    el('hero').innerHTML = `<div class="hero notfound removed" data-notfound="removed">
      <div class="tags"><span class="tag id">#${esc(id)}</span></div>
      <h1 class="gone">${titleHTML(gone.title || id)}</h1>
      <p class="why"><b>Removed from the map${when ? `, ${esc(when)}` : ''}.</b> A restore puts it back.</p>
      <p><button type="button" class="tag" data-restore="${esc(id)}">restore</button></p>
    </div>`
    document.title = `${gone.title || id} (removed) — werk`
  } else {
    const near = nearestIds(id)
    el('hero').innerHTML = `<div class="hero notfound unknown" data-notfound="unknown">
      <h1>No card #${esc(id)}</h1>
      <p class="why">${
        near.length
          ? `Nearest: ${near.map((c) => `<a class="ref" href="${esc(cardHref(c))}">#${esc(c)}</a>`).join(', ')}`
          : `The map holds no card with a similar id. Use the search box, or <a href="${cardHref(HOME)}">go to the home</a>.`
      }</p>
    </div>`
    document.title = `No card #${id} — werk`
  }
  el('sections').innerHTML = ''
  renderContext()
}

function render() {
  const id = mapCard
  if (id === HOME) return renderHome()
  if (!node(id)) return renderNotFound(id)
  const n = node(id)
  const chain = ancestors(id)
  const depth = Math.min(chain.length, 3)

  // One line high. The last two segments always show, a third when the pane is wide
  // (container query). Hover opens the whole chain as an overlay, so the layout never moves.
  // Every path starts at the home (#ui-home).
  const segs = [`<button class="crumb" data-go="${HOME}">Home</button>`]
    .concat(chain.map((c) => `<button class="crumb" data-go="${esc(c)}">${titleHTML(titleOf(node(c)))}</button>`))
    .concat(`<span class="crumb now">${titleHTML(titleOf(n))}</span>`)
  const sep = '<span class="sep">›</span>'
  const tail = segs.slice(-3).map((s, i, a) => (a.length === 3 && i === 0 ? s.replace('class="crumb', 'class="crumb c3') : s))
  const more = segs.length > 2 ? `<span class="crumb-more${segs.length === 3 ? ' n3' : ''}">…</span>` : ''
  el('crumbs').innerHTML =
    `<div class="crumbs-row">${[more, ...tail].filter(Boolean).join(sep)}</div>` +
    (segs.length > 2 ? `<div class="crumbs-full">${segs.join(sep)}</div>` : '')

  // The header counts the subtree of the open card. Only the home counts the whole map.
  el('counts').innerHTML = rollupLine(rollup(id), 'this subtree,', true)

  const alarms = []
  // A stale card has no alarm: the STALE chip and the red card edge already say it.
  if (!G.stale.has(id) && G.postponed.has(id)) {
    alarms.push(`<div class="alarm gray"><b>Paused.</b> A card this one depends on was postponed, not invalidated. It still holds.</div>`)
  }
  // The root used to list every proposal, stale card, and postponed card here. Those lists
  // live in the Flow tab now, with filters. #ui-flow-list.
  el('alarms').innerHTML = alarms.join('')

  // A proposed removal is drawn in the stale red, not the proposal blue: the ✓ takes the
  // card out of the map. #map-remove.
  const removing = n.pending?.remove ? ' removing' : ''
  const tags = [
    `<button class="tag id" data-copy="${esc(id)}" title="Copy the id">#${esc(id)}</button>`,
    `<span class="tag kind">${esc(n.kind)}</span>`,
    n.status ? `<span class="tag ${n.status}">${esc(n.status)}</span>` : '',
    G.stale.has(id) ? `<span class="tag stale">stale</span>` : '',
    // #ui-review-mark: a ring that turns, apart from the conversation dot.
    G.stale.has(id) && liveReviews.has(id)
      ? `<span class="tag reviewing" title="A reviewer is reading this stale card"><i class="ring-spin"></i>under review</span>`
      : '',
    G.postponed.has(id) ? `<span class="tag postponed">paused</span>` : '',
    G.postponedOrigins.has(id) ? `<span class="tag postponed" title="Postponed, not wrong. Work on it waits.">postponed</span>` : '',
    n.pending ? `<span class="tag pending${removing}">proposed</span>` : '',
    n.proposed ? `<span class="tag ghost">proposed</span>` : '',
    G.unchallenged.has(id)
      ? `<span class="tag unchallenged"${n.noAlternativeWhy ? ` title="${esc(n.noAlternativeWhy)}"` : ''}><i class="ring unchallenged"></i>no option weighed</span>`
      : '',
    livePlans.has(id)
      ? `<button type="button" class="tag planning" data-open-plan="${esc(id)}" title="A plan of this subtree is running — open it on the board"><span class="pulse"></span>planning</button>`
      : '',
    n.who ? `<span class="tag">${esc(n.who === 'prototype' ? 'build it first' : n.who === 'you' ? 'you decide' : 'I decide')}</span>` : '',
  ].join('')

  const acceptLabel = n.proposed ? 'Accept this card into the map' : 'Accept this proposed change'
  const removeLabel = n.proposed ? 'Discard this proposed card' : 'Remove this card from the map'
  const removeTitle = `${removeLabel} — ${n.proposed ? 'it never entered the map' : 'reversible'}`
  const view = n.pending && !n.pending.remove ? diffViewOf(id, n) : null
  el('hero').innerHTML = `<div class="hero d${depth} ${classOf(id)}${n.pending ? ` pending${removing}` : ''}">
    <div class="locate-btns">
      ${n.pending || n.proposed ? `<button type="button" class="locate-btn accept-btn${removing}" data-accept-change="${esc(id)}" title="${acceptLabel}" aria-label="${acceptLabel}">✓</button>` : ''}
      ${
        // The ✕ removes a real card and discards a proposed one. A pending removal has its
        // ✓ instead — #ui-remove-btn.
        isTop(id) || n.pending?.remove
          ? ''
          : `<button type="button" class="locate-btn remove-btn" data-remove="${esc(id)}" title="${removeTitle}" aria-label="${removeLabel}">✕</button>`
      }
      ${
        n.kind === 'card' && !n.proposed && !isTop(id)
          ? `<button type="button" class="locate-btn build-btn" data-build-subtree="${esc(id)}" disabled title="Checking whether this subtree can be built…" aria-label="Build this subtree">▶</button>`
          : ''
      }
      <button type="button" class="locate-btn" data-locate="${esc(id)}" title="Find this card in the graph" aria-label="Find this card in the graph">⌖</button>
      <button type="button" class="locate-btn" data-locate-diagram="${esc(id)}" title="Find this card in the system diagram" aria-label="Find this card in the system diagram">▦</button>
    </div>
    <div class="tags">${tags}</div>
    ${n.kind === 'card' && !n.proposed && !isTop(id) ? `<div class="build-ctl" data-build-ctl="${esc(id)}" hidden></div>` : ''}
    ${diffSwitchHTML(id, n)}
    <h1${view === 'after' && n.pending.title !== undefined ? ' class="chg"' : ''}>${
      n.pending?.title !== undefined && view !== 'before'
        ? view === 'after'
          ? titleHTML(n.pending.title)
          : inlineDiffHTML(titleOf(n), n.pending.title)
        : titleHTML(titleOf(n))
    }</h1>
    ${
      n.pending?.why !== undefined && view !== 'before'
        ? view === 'after'
          ? `<p class="why chg">${cardLinks(esc(n.pending.why), knows)}</p>`
          : `<div class="why">${inlineDiffHTML(n.why ?? '', n.pending.why)}</div>`
        : n.why
          ? `<p class="why">${cardLinks(esc(n.why), knows)}</p>`
          : ''
    }
    ${n.finding ? `<p class="why">${cardLinks(esc(n.finding), knows)}</p>` : ''}
    ${n.url ? `<p class="why"><a href="${esc(n.url)}" target="_blank" rel="noreferrer">${esc(n.url)}</a></p>` : ''}
    ${n.why_not ? `<p class="why">Not chosen: ${esc(n.why_not)}</p>` : ''}
    ${n.text ? `<div class="body">${md(n.text, knows)}</div>` : ''}
    ${n.pending ? pendingHTML(id, n) : n.body ? `<div class="body">${md(n.body, knows)}</div>` : ''}
    ${rollupBar(rollup(id))}
    ${rollupLine(rollup(id), 'this card and everything below it,')}
  </div>`

  const kids = children(id)
  const dependsOn = out(id, 'depends_on')
  const dependedBy = inc(id, 'depends_on')
  const evidence = out(id, 'supported_by')
  const citedBy = inc(id, 'supported_by')
  const options = inc(id, 'alternative_to')
  const parents = out(id, 'refines')
  const alternativeTo = out(id, 'alternative_to')
  /** A link with a proposed end is held: it is drawn, but it derives nothing yet. */
  const heldLink = (from, to, type) => (G.ghostEdges ?? []).some((e) => e.from === from && e.to === to && e.type === type)

  el('sections').innerHTML = [
    killHTML(id, n),
    // #ui-card-page-empty: a top card with nothing below shows the panel in place of the section.
    // A card deeper in the tree has no panel: its detail fills the page.
    isTop(id) && !kids.length
      ? emptyPanelHTML()
      : section(
          `${kids.length} below${kids.filter(isGhost).length ? ` · ${kids.filter(isGhost).length} proposed` : ''}`,
          kids.length ? `<div class="grid">${kids.map(cardHTML).join('')}</div>` : '',
        ),
    section(
      'Refines',
      parents.length
        ? `<div class="list">${rowsHTML(
            parents,
            () => 'refines',
            null,
            (to) => heldLink(id, to, 'refines'),
          )}</div>`
        : '',
    ),
    section(
      'Alternative to',
      alternativeTo.length
        ? `<div class="list">${rowsHTML(
            alternativeTo,
            () => 'alternative to',
            null,
            (to) => heldLink(id, to, 'alternative_to'),
          )}</div>`
        : '',
    ),
    // #map-contract: a waiver shows with its written reason.
    section(
      'Options',
      options.length
        ? `<div class="grid">${options.map(cardHTML).join('')}</div>`
        : n.noAlternative
          ? `<p class="why">No option weighed: ${esc(n.noAlternativeWhy ?? 'no reason recorded')}</p>`
          : '',
    ),
    section(
      'Evidence',
      evidence.length
        ? `<div class="list">${rowsHTML(
            evidence,
            (x) => x.kind,
            null,
            (to) => heldLink(id, to, 'supported_by'),
          )}</div>`
        : '',
    ),
    flagWhyHTML(id),
    flaggedDependsOnHTML(id),
    section(
      'Depends on',
      dependsOn.length
        ? `<div class="list">${rowsHTML(
            dependsOn,
            () => 'depends on',
            (to) => linkWhy(id, to),
            (to) => heldLink(id, to, 'depends_on'),
          )}</div>`
        : n.noBasis
          ? `<p class="why">No basis: ${esc(n.noBasisWhy ?? 'no reason recorded')}</p>`
          : '',
    ),
    section(
      'Depend on this card',
      dependedBy.length
        ? `<div class="list">${rowsHTML(
            dependedBy,
            () => 'dependent',
            (from) => linkWhy(from, id),
            (from) => heldLink(from, id, 'depends_on'),
          )}</div>`
        : '',
    ),
    section(
      'Cited by',
      citedBy.length
        ? `<div class="list">${rowsHTML(
            citedBy,
            (x) => x.status ?? x.kind,
            null,
            (from) => heldLink(from, id, 'supported_by'),
          )}</div>`
        : '',
    ),
    threadHTML(id),
  ].join('')

  document.title = `${titleOf(n)} — werk`
  renderContext()
  paintRunningCards()
  paintBuildButton(id)
}

/** #ui-build-button: the Build button asks the server whether the subtree's plan
 *  scope is fully decided, and greys itself with the reason when it is not.
 *  #ui-build-resume: with unfinished work the card shows Resume and Restart… instead of
 *  Build. A run in progress on the subtree or an ancestor disables them, and a line names that
 *  run with a link to its plan card. */
function paintBuildButton(id) {
  const btn = el('hero').querySelector(`[data-build-subtree="${CSS.escape(id)}"]`)
  const ctl = el('hero').querySelector(`[data-build-ctl="${CSS.escape(id)}"]`)
  if (!btn) return
  fetch(`/api/subtree/build?id=${encodeURIComponent(id)}`)
    .then((r) => r.json())
    .then((s) => {
      if (!btn.isConnected) return
      const resume = s.action === 'resume'
      // The map card never shows an enabled Build while unfinished work exists.
      btn.hidden = resume
      btn.disabled = !!s.refusal
      btn.classList.toggle('running', s.running)
      btn.title = s.refusal
        ? `Cannot build this subtree: ${s.refusal}`
        : 'Build this subtree: plan it, then run the merge loop until every ticket is merged. It runs in the background, with no time limit.'
      if (ctl) {
        ctl.innerHTML = buildControlsHTML(id, s)
        ctl.hidden = !ctl.innerHTML
      }
    })
    .catch(() => {})
}

/** The Resume and Restart… controls and the blocking-run line of a map card. Pure. */
function buildControlsHTML(id, s) {
  const blocked = s.blockedBy && s.blockedBy !== id ? s.blockedBy : null
  const name = (run) => (node(run) ? titleOf(node(run)) : `#${run}`)
  const blockLine = blocked
    ? `<button type="button" class="build-blocked" data-open-plan="${esc(blocked)}" title="Open the plan card of #${esc(blocked)} on the board">Blocked by the run on ${esc(name(blocked))} →</button>`
    : ''
  // #ui-build-resume: a run on the subtree itself disables Resume and Restart… too; they stay
  // visible, and the line links to its plan card.
  const runLine =
    s.blockedBy === id
      ? `<button type="button" class="build-blocked" data-open-plan="${esc(id)}" title="Open its plan card on the board">Running — open its plan card →</button>`
      : ''
  if (s.action !== 'resume') return blockLine || runLine
  const busy = s.blockedBy === id ? 'A run is in progress on this subtree' : blocked ? `Blocked by the run on ${name(blocked)}` : null
  const dead = (u) => (u.column === 'building' && !u.live ? ' (process dead)' : '')
  // One group per column, so a ticket number does not read as a count: "7 blocked (tickets 73, 74, …)".
  const byColumn = new Map()
  for (const u of s.unfinished) byColumn.set(u.column, [...(byColumn.get(u.column) ?? []), `${u.id.split('/').pop()}${dead(u)}`])
  const work = [...byColumn]
    .map(([column, ids]) => `${ids.length} ${column} (ticket${ids.length > 1 ? 's' : ''} ${ids.join(', ')})`)
    .join('; ')
  const why = (r) => (r ? ` disabled title="${esc(r)}"` : '')
  return `<span class="build-work" title="${esc(s.unfinished.map((u) => `${u.id} ${u.column}${dead(u)}`).join('\n'))}">Unfinished work: ${esc(work)}</span>
    <button type="button" class="build-resume" data-resume-subtree="${esc(id)}"${why(busy ?? s.refusal)}${(busy ?? s.refusal) ? '' : ' title="Start the merge loop again over the same tickets"'}>Resume</button>
    <button type="button" class="build-restart" data-restart-subtree="${esc(id)}"${why(busy ?? s.restartRefusal)}${(busy ?? s.restartRefusal) ? '' : ' title="End the unfinished work, then plan and run again. Asks first."'}>Restart…</button>
    ${blockLine || runLine}`
}

/** A tab is running while its turn is, and while a background agent it launched still is
 *  — #chat-background-agents. A pending ask is waiting, not running. */
const isRunning = (tab) =>
  tab?.status?.state === 'running' || tab?.status?.state === 'thinking' || tab?.status?.state === 'writing' || tab?.background?.length > 0

/**
 * #chat-tabs-signal, point 1: a pulsing dot on the card a running conversation is homed on,
 * wherever that card shows on the map — the open card itself, a child card, a row, a crumb. `main`
 * has no home card, so its current card stands in.
 */
function paintRunningCards() {
  const homes = new Set()
  for (const tab of tabs.values()) if (isRunning(tab)) homes.add(tab.home ?? tab.at)
  el('hero').querySelector('.hero')?.classList.toggle('convo-running', homes.has(mapCard))
  for (const b of el('sections').querySelectorAll('.card[data-go], .row[data-go]')) {
    b.classList.toggle('convo-running', homes.has(b.dataset.go))
  }
  // An ancestor in the breadcrumbs too. The graph view and the system diagram do not show it.
  for (const b of el('crumbs').querySelectorAll('.crumb[data-go]')) {
    b.classList.toggle('convo-running', homes.has(b.dataset.go))
  }
}

/** Notes left on this card. The chat pane is where you add them. */
function threadHTML(id) {
  const notes = G.notes[id] ?? []
  if (notes.length === 0) return ''
  return `<section><h2>Notes on this card</h2>
    <div class="thread">
      ${notes
        .map(
          (m) => `<div class="note ${esc(m.from)}"><span class="k">${esc(m.from)}</span>
            <span class="t">${cardLinks(esc(m.text), knows)}</span>
            <span class="when">${esc(m.at.slice(11, 16))}</span></div>`,
        )
        .join('')}
    </div></section>`
}

// ---------- the chat pane ----------
// Several conversations at once, in tabs. See #chat-tabs. Each is its own Agent on the
// server, forked at a card (#chat-tabs-fork) and named after it (#chat-home-card). This module
// keeps one DOM subtree per conversation — all but the active one sit `hidden` — so a
// background tab keeps rendering its own stream without being on screen.

const chatLogs = el('chat-logs')
const chatInput = el('chat-input')
const chatState = el('chat-state')
const interruptBtn = el('interrupt-btn')
const modelSelect = el('model-select')
const effortSelect = el('effort-select')
const contextPie = el('context-pie')
const contextPop = el('context-pop')
const contextPopText = el('context-pop-text')
const contextClear = el('context-clear')
const tabStrip = el('tab-strip')
const tabScroll = el('tab-scroll')
const tabChips = el('tab-chips')
const tabPinned = el('tab-pinned')
const tabMore = el('tab-more')
const parkedMenu = el('tab-parked-menu')
const tabSearch = el('tab-search')
const tabRows = el('tab-rows')
const tabAdd = el('tab-add')
const addMenu = el('tab-add-menu')
const deadBar = el('dead-bar')
const bgLine = el('bg-line')
const deadLine = el('dead-line')
const deadText = el('dead-text')
const deadCopy = el('dead-copy')
const chatToast = el('chat-toast')
/** What the composer says when no agent is dead. #chat-pane-dead swaps it and puts it back. */
const COMPOSER_HINT = chatInput.placeholder

const MAX_VISIBLE_TABS = 5
/** #chat-assistant-tab: the assistant's conversation. Its chip is pinned first, outside the
 *  strip's order: it is never parked and does not count toward MAX_VISIBLE_TABS. */
const ASSISTANT = 'assistant'
/** Whether the server has an assistant conversation for this project. */
let assistantOn = false
/** #chat-assistant-tab: the chips in position order, the assistant first. Cmd+1.. and the
 *  step keys walk this order. */
const stripOrder = () => (assistantOn ? [ASSISTANT, ...tabOrder] : tabOrder)
const TABS_KEY = projectKey('werk-tabs-v1')

/** #chat-assistant-topics: a click on a topic chip shows that topic alone. */
const topicFilter = createTopicFilter({
  chatLogs,
  bar: el('filter-bar'),
  to: el('to-topic'),
  bodyHTML: (m) => bodyHTML(m),
  fullLog: () => tabs.get(ASSISTANT)?.logEl,
  isActive: () => activeName === ASSISTANT,
  tasks: () => shownTasks(tabs.get(ASSISTANT)?.background ?? []),
  storageKey: projectKey('werk-topic'),
})

/** #chat-tabs-reload's fallback: what the `reload` handler stashed in sessionStorage —
 *  every tab's draft, and every half-filled question form. Read once, then dropped. Both are
 *  the project's own (#proj-display): a switch of project reloads this same browser tab. */
function takeStashed(key) {
  // A page from before the key held the project's name stashed under the bare key.
  const held = sessionStorage.getItem(projectKey(key)) === null ? key : projectKey(key)
  try {
    return JSON.parse(sessionStorage.getItem(held) || '{}')
  } catch {
    return {}
  } finally {
    sessionStorage.removeItem(held)
  }
}
const stashedDrafts = takeStashed('werk-drafts')

/** One entry per conversation this browser knows about. Not persisted itself — see
 *  saveTabsState/loadTabsState for what survives a reload. */
const tabs = new Map()
/** Visible chip order — stable (insertion order), so Cmd+1..5 stays learnable. #chat-tabs-strip. */
let tabOrder = []
/** Parked, hidden from the strip, listed in the "…" menu. #chat-tabs-park. */
let parkedOrder = []
/** Set once the saved strip is loaded, so a status that arrives first cannot park a tab
 *  whose own status is not known yet. */
let tabsReady = false
let activeName = 'main'

function loadTabsState() {
  try {
    const saved = JSON.parse(localStorage.getItem(TABS_KEY) || 'null')
    // Not "includes main": #chat-tabs-park can park main like any other tab, and a strip
    // without it is still a valid strip to restore. An empty one too: the assistant's chip
    // stays beside it.
    if (saved && Array.isArray(saved.order)) return saved
  } catch {}
  return { order: ['main'], parked: [], active: 'main' }
}

function saveTabsState() {
  // #chat-tabs-follow: each tab's own position survives a reload, not only the active one's
  // (which the address already carries).
  const at = {}
  for (const [name, tab] of tabs) if (tab.at) at[name] = tab.at
  // #chat-tabs-park / #chat-tabs-park: the ⋯ list's order and the cap's choice of tab to
  // park both read lastTouch, so it survives a reload too.
  const touched = {}
  for (const [name, tab] of tabs) touched[name] = tab.lastTouch
  localStorage.setItem(TABS_KEY, JSON.stringify({ order: tabOrder, parked: parkedOrder, active: activeName, at, touched }))
  // #chat-history: which chats are open or parked is this strip.
  chatHistory.paint()
}

/** A conversation's DOM and local state, created the first time anything mentions it —
 *  a fork response, an SSE event tagged with its name, or a saved tab list on reload. */
function ensureTab(name, home) {
  let tab = tabs.get(name)
  if (tab) {
    if (home != null && tab.home == null) tab.home = home
    return tab
  }
  const logEl = document.createElement('div')
  logEl.className = 'chat-log'
  logEl.hidden = name !== activeName
  chatLogs.append(logEl)
  tab = {
    name,
    home: home ?? null,
    at: null,
    logEl,
    bubbles: new Map(),
    toolGroup: null,
    /** #chat-turns: turn name -> the element that holds its message and reply, and
     *  the turns sent and not yet ended, oldest first. */
    turnEls: new Map(),
    openTurns: [],
    draft: stashedDrafts[name] ?? '',
    /** #chat-tabs-follow: the images pasted into this tab's draft. They belong to the tab, as
     *  the draft text does, so a switch never sends them with another tab's message. */
    pending: [],
    /** The session's own Claude Code title, from /api/convos. #chat-tabs-park. */
    title: '',
    status: { state: 'idle' },
    model: null,
    context: null,
    background: [],
    wasRunning: false,
    dead: false,
    startedAt: 0,
    lastTouch: Date.now(),
  }
  tabs.set(name, tab)
  return tab
}

/** The card a tab shows in its chip — the card it was forked at, or its own name for `main`. */
const tabLabel = (name) => {
  const home = tabs.get(name)?.home
  return home === HOME ? 'Home' : (home ?? name)
}

/** The tab's card, told apart from another tab on the same card as the chips do it: by the
 *  conversation's title, or by its name when it has none yet. */
function askerLabel(name) {
  const label = tabLabel(name)
  if (![...tabs.keys()].some((other) => other !== name && tabLabel(other) === label)) return label
  const title = tabs.get(name)?.title
  return title ? `${label} · ${title}` : name
}

/**
 * A run of tool calls collapses into one line. It stays open while the next message is
 * another tool call or that call's result; anything else — new agent text, a new turn —
 * closes it, so the next tool call starts a fresh section.
 */
function openGroup(tab, host = tab.logEl) {
  const details = document.createElement('details')
  details.className = 'tool-group'
  details.innerHTML = '<summary><span class="sum-text"></span><span class="sum-time"></span></summary><div class="tool-calls"></div>'
  host.append(details)
  tab.toolGroup = { el: details, summary: details.querySelector('summary'), calls: details.querySelector('.tool-calls') }
  return tab.toolGroup
}

/** The one line shown while the section is collapsed: the latest call, and how many ran.
 *  `group` is null when a tool bubble's id was reused by an earlier, non-tool message —
 *  bubble()'s own reopen-from-DOM fix (#werk-mc-nullgroup) only covers a tool node that
 *  really is inside a .tool-group; this covers the case where it never was one. */
function updateSummary(group) {
  if (!group) return
  const calls = [...group.calls.children]
  const n = calls.length
  const last = calls[n - 1]?.querySelector('.txt')?.textContent.trim() ?? ''
  group.summary.querySelector('.sum-text').textContent = `${last} · ${n} ${n === 1 ? 'call' : 'calls'}`
  paintTimer(group.el)
  group.el.classList.toggle(
    'has-error',
    calls.some((c) => c.querySelector('.tool-out.failed')),
  )
}

// ---------- #chat-pane-running: the tool call in progress counts its seconds ----------
// A call starts when its block is complete and ends with its result, with the next message
// of the agent, or when the turn leaves the running state. Its time shows beside the call in
// the opened run, and the run's line shows the latest call's time, counting while it runs.

/** The whole seconds a call has run, up to its end, or up to now while it still runs. */
function callSeconds(node) {
  const end = node.dataset.end ? Number(node.dataset.end) : Date.now()
  return `${Math.max(0, Math.floor((end - Number(node.dataset.start)) / 1000))}s`
}

function paintCallTime(node) {
  if (!node.dataset.start) return
  let span = node.querySelector(':scope > .tool-time')
  if (!span) {
    span = document.createElement('span')
    span.className = 'tool-time'
    node.querySelector(':scope > .txt')?.after(span)
  }
  span.textContent = ` · ${callSeconds(node)}`
}

/** The timer on a run's line is the latest call's. */
function paintTimer(details) {
  const sum = details.querySelector(':scope > summary > .sum-time')
  const last = details.querySelector(':scope > .tool-calls')?.lastElementChild
  if (sum) sum.textContent = last?.dataset.start ? ` · ${callSeconds(last)}` : ''
}

/** Every call of this tab that has no end yet ends at `ms`. */
function endOpenCalls(tab, ms) {
  const groups = new Set()
  for (const node of tab.logEl.querySelectorAll('.tool-call[data-start]:not([data-end])')) {
    node.dataset.end = String(Math.max(ms, Number(node.dataset.start)))
    paintCallTime(node)
    const details = node.closest('.tool-group')
    if (details) groups.add(details)
  }
  for (const details of groups) paintTimer(details)
}

setInterval(() => {
  for (const node of document.querySelectorAll('.tool-call[data-start]:not([data-end])')) {
    paintCallTime(node)
    const details = node.closest('.tool-group')
    if (details) paintTimer(details)
  }
}, 250)

/**
 * #chat-turns: where a message goes. A message with a turn goes into its turn's
 * element, so a reply that streams on after a second message was sent stays above it. A
 * turn this page has not seen, such as after a reload, starts a new element at the bottom.
 * A message with no turn goes at the bottom.
 */
function hostOf(tab, turn) {
  if (!turn) return tab.logEl
  let host = tab.turnEls.get(turn)
  if (!host) {
    host = document.createElement('div')
    host.className = 'turn'
    host.dataset.turn = turn
    tab.logEl.append(host)
    tab.turnEls.set(turn, host)
  }
  return host
}

/** The turn has started, so its message no longer waits. */
function unwait(tab, turn) {
  tab.turnEls.get(turn)?.querySelector(':scope > .turn-wait')?.remove()
}

/** The turn has ended, by its end line or by the agent's exit. The next one starts. */
function endTurn(tab, turn) {
  tab.openTurns = tab.openTurns.filter((t) => t !== turn)
  unwait(tab, turn)
  if (tab.openTurns[0]) unwait(tab, tab.openTurns[0])
}

const turnRunning = (s) => s.state === 'thinking' || s.state === 'running' || s.state === 'writing' || s.state === 'asking'

/** An agent that is not running has no open turn, whatever the transcript lost. */
function endAllTurns(tab) {
  for (const turn of tab.openTurns) unwait(tab, turn)
  tab.openTurns = []
}

function bubble(tab, id, from, turn) {
  let node_ = tab.bubbles.get(id)
  if (node_) {
    // A tool call is rendered once while it streams and again when the log replays it
    // finished. Its group can have closed in between — a later, non-tool message sets
    // tab.toolGroup to null. Reopen it from the node's own DOM, or updateSummary crashes
    // on a null group the moment this call's result comes in.
    if (from === 'tool' && !tab.toolGroup) {
      const details = node_.closest('.tool-group')
      if (details) tab.toolGroup = { el: details, summary: details.querySelector('summary'), calls: details.querySelector('.tool-calls') }
    }
    return node_
  }
  node_ = document.createElement('div')
  node_.dataset.id = id
  const host = hostOf(tab, turn)
  if (turn) unwait(tab, turn)
  if (from === 'tool') {
    node_.className = 'tool-call'
    node_.innerHTML = '<div class="txt raw"></div>'
    const group = tab.toolGroup?.el.parentElement === host ? tab.toolGroup : openGroup(tab, host)
    group.calls.append(node_)
  } else {
    tab.toolGroup = null
    node_.className = `msg ${from}`
    // `raw` keeps the newlines of unrendered text. It goes when Markdown replaces it.
    node_.innerHTML = from === 'thinking' ? '<span class="on">thinking</span><div class="txt raw"></div>' : '<div class="txt raw"></div>'
    host.append(node_)
  }
  tab.bubbles.set(id, node_)
  return node_
}

const atBottomOf = (el_) => el_.scrollHeight - el_.scrollTop - el_.clientHeight < 80

function keepDown(el_, was) {
  if (was) el_.scrollTop = el_.scrollHeight
}

/** A raw text append, used while a block streams. Markdown waits for the final form. */
function applyDelta(tab, { id, from, text, turn }) {
  // #chat-assistant: the input of a call holds a subagent's prompt, so while a call of the
  // assistant streams it shows its name only, which comes first.
  if (from === 'tool' && tab.name === ASSISTANT && tab.bubbles.get(id)?.textContent) return
  const was = atBottomOf(tab.logEl)
  const fresh = !tab.bubbles.has(id)
  const node_ = bubble(tab, id, from, turn)
  const txt = node_.querySelector('.txt')
  txt.textContent += text
  // #chat-assistant-topics: the prefix of a streaming reply names its topic before it ends.
  const starts = from === 'agent' && !node_.dataset.topic ? topicOfStream(txt.textContent) : undefined
  if (starts) setTopic(node_, starts)
  if (fresh || starts) paintTopics(tab)
  if (from === 'tool') {
    // The first part of a call starts its timer. The finished block restarts it from the
    // server's own time.
    if (!node_.dataset.start) node_.dataset.start = String(Date.now())
    paintCallTime(node_)
    updateSummary(tab.toolGroup)
  }
  keepDown(tab.logEl, was)
}

/**
 * #chat-assistant-topics: one chip above each block of one topic in the assistant's log.
 * @param {any} tab
 */
function paintTopics(tab) {
  if (tab.name !== ASSISTANT || tab.rebuilding) return
  const was = atBottomOf(tab.logEl)
  paintTopicBlocks(tab.logEl)
  keepDown(tab.logEl, was)
}

/**
 * A log built from many lines gets its topic blocks once, after the last one.
 * @param {any} tab
 * @param {any[]} messages
 */
function addAll(tab, messages) {
  tab.rebuilding = true
  for (const m of messages) addChat(tab, m)
  tab.rebuilding = false
  paintTopics(tab)
}

/**
 * A finished line of a log, and the topic blocks it changes.
 * @param {any} tab
 * @param {any} m
 */
function addChat(tab, m) {
  drawChat(tab, m)
  paintTopics(tab)
}

/** The finished block. Markdown renders here, replacing whatever streamed. */
function drawChat(tab, m) {
  // #chat-assistant: a hidden result still ends its call's timer. Nothing else hidden counts.
  const hidden = tab.name === ASSISTANT && !shownInAssistant(m)
  if (hidden && m.from !== 'result') return
  // #chat-turns: a message sent while another turn is open waits under a mark.
  if (m.from === 'you' && m.turn && !tab.openTurns.includes(m.turn)) {
    tab.openTurns.push(m.turn)
  }
  if (m.done && m.turn) endTurn(tab, m.turn)
  if (m.from === 'you') tab.logEl.querySelector(':scope > .chat-empty')?.remove()
  // #chat-assistant-topics: a line with no text files the message of its turn under a topic.
  if (m.from === 'system' && !m.text) {
    if (m.topic && m.turn) hostOf(tab, m.turn).dataset.sent = m.topic.id
    return
  }
  const was = atBottomOf(tab.logEl)
  // Anything the agent says after a call, or its result, ends the call. A message of the
  // person does not: it can arrive while the call runs.
  if (m.from !== 'tool' && m.from !== 'you' && m.at) endOpenCalls(tab, Date.parse(m.at))
  if (hidden) return

  if (m.from === 'tool') {
    const node_ = bubble(tab, m.id, 'tool', m.turn)
    node_.innerHTML = bodyHTML(m)
    setTopic(node_, m.topic)
    node_.dataset.start = String(Date.parse(m.at) || Date.now())
    delete node_.dataset.end
    paintCallTime(node_)
    updateSummary(tab.toolGroup)
    keepDown(tab.logEl, was)
    return
  }

  // A tool's result has no id of its own — it lands on the call that just opened the group.
  if (m.from === 'result' && tab.toolGroup?.calls.lastElementChild) {
    const last = tab.toolGroup.calls.lastElementChild
    last.insertAdjacentHTML('beforeend', `<div class="tool-out${m.error ? ' failed' : ''}">${bodyHTML(m)}</div>`)
    updateSummary(tab.toolGroup)
    keepDown(tab.logEl, was)
    return
  }

  // A message sent mid-reply does not close the reply's open tool group: the reply's next
  // tool call still belongs in it, above the message.
  if (!(m.from === 'you' && m.turn)) tab.toolGroup = null
  // A suggested next action is only an offer until the next message is sent.
  if (m.from === 'you') for (const b of tab.logEl.querySelectorAll('.next-btns')) b.remove()
  // #chat-tabs-signal: an unclicked offer blinks the tab like a pending ask does.
  if (!tab.readOnly && (m.from === 'you' || m.from === 'agent')) {
    const offer = m.from === 'agent' && nextOffers(m.text).length > 0
    if (!!tab.offer !== offer) {
      tab.offer = offer
      settleTabs()
    }
    // #chat-next-map-answer: the map operations the latest agent message offers, each marked
    // done as its ✓ or ✕ succeeds. The person's next message ends the offer.
    tab.mapOffer = m.from === 'agent' ? mapOffers(m.text).map((o) => ({ ...o, done: false })) : []
  }
  const node_ = m.id ? bubble(tab, m.id, m.from, m.turn) : null
  const html = bodyHTML(m)
  const host = hostOf(tab, m.turn)
  if (m.turn && m.from !== 'you') unwait(tab, m.turn)
  if (node_) {
    node_.className = `msg ${m.from}${m.error ? ' failed' : ''}`
    node_.innerHTML = html
    node_.querySelector('.txt')?.classList.remove('raw')
    // #chat-tabs-fork: a fork's "continued from" link finds this message by its time.
    node_.dataset.at = m.at
    setTopic(node_, m.topic)
  } else {
    host.insertAdjacentHTML(
      'beforeend',
      `<div class="msg ${esc(m.from)}${m.error ? ' failed' : ''}${m.late ? ' late' : ''}" data-at="${esc(m.at)}">${html}</div>`,
    )
    setTopic(host.lastElementChild, m.topic)
    if (m.done) host.lastElementChild.dataset.done = '1'
    if (m.from === 'you' && m.turn && tab.openTurns[0] !== m.turn && tab.openTurns.includes(m.turn)) {
      host.insertAdjacentHTML('beforeend', '<div class="turn-wait">waits for the reply above</div>')
    }
  }
  keepDown(tab.logEl, was)
}

// ---------- #chat-pane-empty ----------
// A conversation with no message of the person offers starter messages. A click puts one in
// the composer to edit and send; it never sends.
const STARTERS = ['Explain this card', 'Find gaps under this card', 'Propose the next decision']

function paintEmpty(tab) {
  tab.logEl.querySelector(':scope > .chat-empty')?.remove()
  if (tab.logEl.querySelector('.msg.you')) return
  tab.logEl.insertAdjacentHTML(
    'beforeend',
    `<section class="chat-empty"><h3>Ask about the open card</h3><div class="starters">${STARTERS.map(
      (t) => `<button type="button" class="starter" data-chat-starter>${esc(t)}</button>`,
    ).join('')}</div></section>`,
  )
}

document.addEventListener('click', (e) => {
  const starter = e.target.closest('[data-chat-starter]')
  if (starter) fillComposer(starter.textContent)
})

function shotsHTML(paths) {
  if (!paths?.length) return ''
  return `<div class="shot-row">${paths
    .map((p, i) => {
      const name = encodeURIComponent(p.split('/').pop())
      // #proj-address: the browser loads these itself, so the address names the project here.
      return `<a class="sent-shot" href="${BASE}/api/image?name=${name}" target="_blank">
        <img src="${BASE}/api/image?name=${name}" alt="">
        <span class="shot-n">[Image #${i + 1}]</span></a>`
    })
    .join('')}</div>`
}

/**
 * #chat-next-button: one button for each reply that the last line of an agent message offers,
 * in the order written. #chat-next-shapes decides which lines offer what.
 */
function bodyHTML(m) {
  const card = m.card ? `<span class="on">${m.card === HOME ? 'Home' : `#${esc(m.card)}`}</span>` : ''
  if (m.from === 'you') return `${card}${shotsHTML(m.images)}<div class="txt raw">${cardLinks(esc(m.text), knows)}</div>`
  if (m.from === 'agent') {
    const offers = nextOffers(m.text)
    const next = offers.length
      ? `<div class="next-btns">${offers.map((o) => `<button type="button" class="next-btn" data-say="${esc(o)}">${esc(o)}</button>`).join('')}</div>`
      : ''
    // #chat-assistant-topics: a block of the assistant shows no prefix. The log draws its
    // topic as a chip above the block of lines it stands in.
    if (m.topic) return `${card}<div class="txt">${md(stripTopic(m.text), knows)}</div>${next}`
    return `${card}<div class="txt">${md(m.text, knows)}</div>${next}`
  }
  if (m.forkOf) {
    const { convo, at } = m.forkOf
    const jump = at
      ? ` <button type="button" class="fork-jump" data-convo="${esc(convo)}" data-at="${esc(at)}">Go to the last message before the fork</button>`
      : ''
    return `<div class="txt">Continued from <b>${esc(convo)}</b>.${jump}</div>`
  }
  if (m.from === 'thinking') return `<span class="on">thinking</span><div class="txt">${esc(m.text)}</div>`
  if (m.from === 'tool') return `<div class="txt">${esc(m.text)}</div>`
  if (m.from === 'result') {
    const lines = m.text.split('\n')
    const head = lines.slice(0, 6).join('\n')
    const rest =
      lines.length > 6
        ? `<details><summary>${lines.length - 6} more lines</summary><pre>${esc(lines.slice(6).join('\n'))}</pre></details>`
        : ''
    return `<div class="txt"><pre>${esc(head)}</pre>${rest}</div>`
  }
  return `${card}<div class="txt">${esc(m.text)}</div>`
}

// ---------- approval ----------
// Whatever an agent waits for from the person shows here, at the bottom of the pane where the
// composer is, not in the log. The assistant's tab lists the requests of every conversation.
const askList = createAskBar({
  bar: el('asks'),
  inbox: ASSISTANT,
  active: () => activeName,
  label: (name) => askerLabel(name),
  goTo: (name) => switchTo(name),
  // Before the strip is loaded its first paint comes later, and reads the list then.
  changed: () => {
    if (tabsReady) settleTabs()
  },
  stashed: takeStashed('werk-answers'),
})

// #chat-assistant-topics: Escape leaves the view of one topic. A question, a menu or a search
// field that takes Escape comes first.
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || e.defaultPrevented || !topicFilter.shown()) return
  if (e.target !== chatInput && typing()) return
  e.preventDefault()
  topicFilter.close()
})

async function loadAsks() {
  const { open } = await (await fetch('/api/ask/open')).json()
  askList.apply(open)
}

// ---------- the running indicator ----------
// Only the active tab paints chatState/modelSelect. Every tab still tracks its own status —
// see the `status` stream handler — so switching to it shows the right thing immediately.
let ticker = null

/** #chat-background-agents: a permanent line pinned to the bottom of the pane while the active
 *  tab has a background agent running. Its own element, so a new turn starting — which
 *  repaints #chat-state — does not replace it. Gone once the last one finishes. */
function renderBgLine() {
  const all = tabs.get(activeName)?.background ?? []
  const bg = activeName === ASSISTANT ? shownTasks(all) : all
  bgLine.hidden = bg.length === 0
  bgLine.innerHTML = bg.length
    ? `<i class="pulse"></i>running in the background: ${esc(bg.map((t) => shortName(t.description || t.type)).join(', '))}`
    : ''
  // The bar of one topic counts the tasks that run under it.
  topicFilter.paintBar()
}

/** The header row's state: a dot, then one line of text that is cut when the row is narrow. */
function setState(dotHTML, text) {
  chatState.innerHTML = `${dotHTML}<span class="state-text">${esc(text)}</span>`
  chatState.title = text
}

/** 2100 as "2.1k"; a smaller count as it is. */
const tokensText = (n) => (n >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k` : String(n))

// ---------- #chat-pane-dead ----------
/** The whole error output of the agent that stopped, for the Copy error button. */
let deadError = ''

/** While the active conversation is dead: one red line with the first line of the error, a
 *  button that copies all of it, and a composer that says the next message starts a new agent. */
function paintDead(s) {
  const dead = s.state === 'dead'
  deadLine.hidden = !dead
  chatInput.placeholder = dead ? 'Your next message starts a new agent' : COMPOSER_HINT
  if (!dead) return
  deadError = s.detail ?? ''
  const first =
    deadError
      .split('\n')
      .find((l) => l.trim())
      ?.trim() ?? ''
  deadText.textContent = `The agent stopped: ${first}`
  deadText.title = first
  deadCopy.textContent = 'Copy error'
}

deadCopy.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(deadError)
  } catch {
    // No clipboard permission: select the text in a scratch field and copy it the old way.
    const scratch = document.createElement('textarea')
    scratch.value = deadError
    document.body.append(scratch)
    scratch.select()
    document.execCommand('copy')
    scratch.remove()
  }
  deadCopy.textContent = 'Copied'
  setTimeout(() => {
    if (deadCopy.textContent === 'Copied') deadCopy.textContent = 'Copy error'
  }, 1500)
})

function paintStatusUI(s) {
  const running = turnRunning(s)
  const bg = tabs.get(activeName)?.background ?? []
  chatState.classList.toggle('busy', running || bg.length > 0)
  renderBgLine()
  // Switching models restarts the child, which would kill a turn in flight.
  modelSelect.disabled = running
  effortSelect.disabled = running
  // Waiting for you already has its own way out — answer or deny the ask — so the button
  // only needs to cover the turn actually running unattended.
  interruptBtn.hidden = s.state !== 'thinking' && s.state !== 'running' && s.state !== 'writing'
  clearInterval(ticker)
  ticker = null
  paintDead(s)
  chatState.classList.toggle('waiting', s.state === 'asking')
  if (s.state === 'dead') {
    setState('<i class="pulse dead"></i>', 'agent stopped')
    return
  }
  if (!running) {
    chatState.innerHTML = ''
    chatState.title = ''
    return
  }
  const startedAt = tabs.get(activeName)?.startedAt || Date.now()
  const paint = () => {
    const seconds = Math.floor((Date.now() - startedAt) / 1000)
    // #chat-pane-waiting: a still amber dot, and the word says the agent waits for the person.
    if (s.state === 'asking') {
      setState('<i class="pulse wait"></i>', `waits for you · ${seconds}s`)
      return
    }
    // #chat-pane-running: a pulse, what the agent is doing, seconds, and tokens.
    const what = s.state === 'running' ? `running ${s.detail ?? 'a tool'}` : s.state === 'writing' ? 'writing' : 'thinking'
    const tokens = s.tokens ? ` · ${tokensText(s.tokens)} tokens` : ''
    setState('<i class="pulse"></i>', `${what} · ${seconds}s${tokens}`)
  }
  ticker = setInterval(paint, 200)
  paint()
}

// ---------- #chat-tabs-signal: a background death surfaces like an ask, naming its tab ----------
const deadNotices = new Set()

function renderDeadBar() {
  if (deadNotices.size === 0) {
    deadBar.hidden = true
    deadBar.innerHTML = ''
    return
  }
  deadBar.hidden = false
  deadBar.innerHTML = [...deadNotices]
    .map(
      (name) => `<div class="dead-note">
        <button type="button" data-switch="${esc(name)}">#${esc(tabLabel(name))}</button>'s turn failed.
        <button type="button" data-dismiss="${esc(name)}">Dismiss</button>
      </div>`,
    )
    .join('')
}

function noteDead(name) {
  deadNotices.add(name)
  renderDeadBar()
}

deadBar.addEventListener('click', (e) => {
  const sw = e.target.closest('[data-switch]')
  if (sw) {
    deadNotices.delete(sw.dataset.switch)
    switchTo(sw.dataset.switch)
    renderDeadBar()
    return
  }
  const dis = e.target.closest('[data-dismiss]')
  if (dis) {
    deadNotices.delete(dis.dataset.dismiss)
    renderDeadBar()
  }
})

// ---------- #chat-tabs-strip / #chat-tabs-park / #chat-tabs-open / #chat-tabs-follow ----------

/** #chat-tabs-signal: the tab waits for the person. The list of open requests says so, so the
 *  mark holds whatever status the running turn pushed last, and also after a reload. */
const needsPerson = (tab) => Boolean(tab && (tab.status?.state === 'asking' || tab.offer || askList.waits(tab.name)))

// #tab-chips, #tab-actions and #tab-parked-menu are static elements in index.html, not
// rebuilt here — only their content changes. Rebuilding the lot on every render (this used
// to replace the whole #tab-strip) destroyed the parked menu the moment it was open, since
// a chat/status event repaints the strip far more often than anyone has it open.
function renderTabStrip() {
  // #chat-assistant-tab: the assistant's chip, pinned at the left end in its own colour. It
  // has no close control: it is never parked.
  const shift = assistantOn ? 1 : 0
  if (assistantOn) {
    const tab = tabs.get(ASSISTANT) ?? ensureTab(ASSISTANT)
    const cls = ['tab-chip', 'assistant']
    if (activeName === ASSISTANT) cls.push('active')
    if (isRunning(tab)) cls.push('running')
    // The assistant's tab holds the list of every request, so any of them marks it.
    if (askList.any() || needsPerson(tab)) cls.push('waiting')
    if (tab.dead) cls.push('dead')
    tabPinned.innerHTML = `<button type="button" class="${cls.join(' ')}" data-tab="${ASSISTANT}" title="The assistant: it hands every task to a background subagent">
        <span class="tab-status"><i class="tab-dot"></i></span><span class="tab-label">assistant</span><span class="tab-key">⌘1</span>
      </button>`
  } else tabPinned.innerHTML = ''
  // #chat-tabs-strip: a chip adds the conversation's title only when another chip on the
  // strip has the same card, so two tabs on one card read differently.
  const sharedLabels = new Set(tabOrder.map(tabLabel).filter((l, i, all) => all.indexOf(l) !== i))
  tabChips.innerHTML = tabOrder
    .map((name, i) => {
      const tab = tabs.get(name) ?? ensureTab(name)
      const label = tabLabel(name)
      const n = node(label)
      const cardTitle = n ? titleOf(n) : label
      const withTitle = sharedLabels.has(label) && tab.title
      const title = tab.title ? `${cardTitle} — ${tab.title}` : cardTitle
      const cls = ['tab-chip']
      if (withTitle) cls.push('titled')
      if (name === activeName) cls.push('active')
      if (isRunning(tab)) cls.push('running')
      if (needsPerson(tab)) cls.push('waiting')
      if (tab.dead) cls.push('dead')
      // The label's own overflow/ellipsis, not the chip's: the chip must stay
      // overflow:visible so its corner pieces (::before/::after) aren't clipped.
      const close = canClose() ? `<span class="tab-close" data-close="${esc(name)}" role="button" aria-label="Close">×</span>` : ''
      return `<button type="button" class="${cls.join(' ')}" data-tab="${esc(name)}" title="${esc(title)}">
        <span class="tab-status"><i class="tab-dot"></i>${close}</span><span class="tab-label">${name === 'main' ? 'main' : `#${esc(label)}`}${withTitle ? ` · ${esc(tab.title)}` : ''}</span>${i + shift < 9 ? `<span class="tab-key">⌘${i + shift + 1}</span>` : ''}
      </button>`
    })
    .join('')
  // ⋯ opens the complete list — every conversation, visible or parked, not only the
  // overflow. It counts and lists all of them, so nothing is only reachable by scrolling.
  const total = tabOrder.length + parkedOrder.length
  tabMore.hidden = total <= 1 && !parkedOrder.length
  // #chat-tabs-signal: the button itself blinks for whatever it can't show as a chip — every
  // parked tab, plus a visible one that isn't the current tab. Red wins over yellow.
  const others = [...tabOrder, ...parkedOrder].filter((n) => n !== activeName)
  const otherDead = others.some((n) => tabs.get(n)?.dead)
  const otherWaiting = others.some((n) => needsPerson(tabs.get(n)))
  tabMore.classList.toggle('dead', otherDead)
  tabMore.classList.toggle('waiting', !otherDead && otherWaiting)
  if (!tabMore.hidden) tabMore.innerHTML = `<i class="tab-dot"></i>⋯ ${total}`
  // Every status and background change repaints the strip, so the map's dots ride along.
  paintRunningCards()
}

/** #chat-tabs-search: a conversation matches when every typed word is in its card id, the
 *  card's title or its own title, in any case and any order. No text matches all. */
function tabMatches(name, query) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const label = tabLabel(name)
  const hay = `${name} ${label} ${titleOf(node(label))} ${tabs.get(name)?.title ?? ''}`.toLowerCase()
  return words.every((w) => hay.includes(w))
}

function renderAllTabsMenu() {
  // Oldest touched at top, most recent at the bottom — nearest the ⋯ button that opened it.
  const ordered = [...tabOrder, ...parkedOrder]
    .filter((name) => tabMatches(name, tabSearch.value))
    .sort((a, b) => (tabs.get(a)?.lastTouch ?? 0) - (tabs.get(b)?.lastTouch ?? 0))
  // Enter picks the first row left: the top one, as #chat-tabs-search says.
  const first = tabSearch.value.trim() ? ordered[0] : null
  const keep = tabRows.scrollTop
  tabRows.innerHTML = !ordered.length
    ? '<div class="tab-none">No conversation matches</div>'
    : ordered
        .map((name) => {
          const label = tabLabel(name)
          const tab = tabs.get(name)
          const cls = ['tab-parked-row']
          if (name === activeName) cls.push('active')
          if (name === first) cls.push('first')
          if (tab?.dead) cls.push('dead')
          else if (needsPerson(tab)) cls.push('waiting')
          const mark = name === activeName ? '●' : parkedOrder.includes(name) ? '⋯' : '○'
          return `<div class="${cls.join(' ')}" data-pick="${esc(name)}">
        <span><i class="tab-dot"></i>${esc(mark)} ${name === 'main' ? 'main' : `#${esc(label)}`}</span>
        <small>${esc(tab?.title ?? '')}</small>
      </div>`
        })
        .join('')
  tabRows.scrollTop = keep
  return parkedMenu
}

/** #chat-tabs-search: the menu opens with an empty box that has the focus, and the list
 *  scrolled to its end, where the most recently used conversation is. */
function openAllTabsMenu() {
  tabSearch.value = ''
  renderAllTabsMenu()
  parkedMenu.hidden = false
  positionParkedMenu()
  tabRows.scrollTop = tabRows.scrollHeight
  tabSearch.focus()
  refreshTitles()
}

tabSearch.addEventListener('input', () => {
  renderAllTabsMenu()
  tabRows.scrollTop = 0
})
tabSearch.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault()
    const row = tabRows.querySelector('[data-pick]')
    if (!row) return
    parkedMenu.hidden = true
    switchTo(row.dataset.pick)
  } else if (e.key === 'Escape') {
    e.preventDefault()
    e.stopPropagation()
    if (tabSearch.value) {
      tabSearch.value = ''
      renderAllTabsMenu()
    } else parkedMenu.hidden = true
  }
})

/** #chat-tabs-park: a session's title appears after its first turns, so the menu re-reads
 *  them each time it opens, and repaints if it is still open when they arrive. */
async function refreshTitles() {
  try {
    const { convos } = await (await fetch('/api/convos')).json()
    for (const c of convos) {
      const tab = tabs.get(c.name)
      if (tab) tab.title = c.title ?? ''
    }
    if (!parkedMenu.hidden) renderAllTabsMenu()
  } catch {}
}

/** `.tab-parked-menu` is `position:fixed` with a static `right`, so the only coordinate
 *  left to place is `bottom` — just above whichever button opened it. */
function positionParkedMenu() {
  const rect = tabMore.getBoundingClientRect()
  parkedMenu.style.bottom = `${innerHeight - rect.top + 6}px`
}

parkedMenu.addEventListener('click', (e) => {
  const row = e.target.closest('[data-pick]')
  if (!row) return
  parkedMenu.hidden = true
  const name = row.dataset.pick
  switchTo(name)
})

// Chrome and Firefox already turn a Shift+wheel into horizontal scroll on any scrollable
// element, so this only fires where that didn't happen — Safari reports deltaX:0 either
// way, and this is the one thing that tells the two cases apart.
tabScroll.addEventListener('wheel', (e) => {
  if (e.shiftKey && e.deltaX === 0 && e.deltaY !== 0) {
    e.preventDefault()
    tabScroll.scrollLeft += e.deltaY
  }
})

// #chat-tabs-open: a long press on "+" opens a menu with "Fork" and "Start empty". A
// plain press forks, as before. A right-click opens the same menu. The click that ends a long
// press is swallowed, so it does not also fork.
const LONG_PRESS_MS = 450
let pressTimer = null
let pressOpened = false

function openAddMenu() {
  parkedMenu.hidden = true
  addMenu.hidden = false
  addMenu.style.bottom = `${innerHeight - tabAdd.getBoundingClientRect().top + 6}px`
}

tabAdd.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return
  pressOpened = false
  clearTimeout(pressTimer)
  pressTimer = setTimeout(() => {
    pressOpened = true
    openAddMenu()
  }, LONG_PRESS_MS)
})
for (const type of ['pointerup', 'pointerleave', 'pointercancel']) {
  tabAdd.addEventListener(type, () => clearTimeout(pressTimer))
}
tabAdd.addEventListener('contextmenu', (e) => {
  e.preventDefault()
  openAddMenu()
})

addMenu.addEventListener('click', (e) => {
  const row = e.target.closest('[data-add]')
  if (!row) return
  addMenu.hidden = true
  const tab = tabs.get(activeName)
  const atCard = tab?.at ?? mapCard
  if (row.dataset.add === 'empty') startEmptyAt(atCard)
  else forkAt(activeName, atCard)
})

tabStrip.addEventListener('click', (e) => {
  if (e.target.closest('#tab-add')) {
    if (pressOpened) {
      pressOpened = false
      return
    }
    const tab = tabs.get(activeName)
    forkAt(activeName, tab?.at ?? mapCard)
    return
  }
  if (e.target.closest('#tab-more')) {
    addMenu.hidden = true
    if (parkedMenu.hidden) openAllTabsMenu()
    else parkedMenu.hidden = true
    return
  }
  const close = e.target.closest('[data-close]')
  if (close) {
    e.stopPropagation()
    closeTab(close.dataset.close)
    return
  }
  const chip = e.target.closest('[data-tab]')
  if (!chip) return
  const name = chip.dataset.tab
  const now = Date.now()
  const twice = lastChipClick.name === name && now - lastChipClick.at < DOUBLE_CLICK_MS
  lastChipClick = twice ? { name: '', at: 0 } : { name, at: now }
  if (twice) renameTab(name)
  else switchTo(name)
})

// #chat-title: a double click on a chip renames the conversation. An empty answer gives the
// generated title back; Cancel changes nothing. The strip repaints on every click, which
// destroys the chip before the browser can fire a double click, so two clicks on the same
// chip in a short time are counted here.
const DOUBLE_CLICK_MS = 400
let lastChipClick = { name: '', at: 0 }
async function renameTab(name) {
  const answer = prompt('Title of this conversation (empty for the generated title)', tabs.get(name)?.title ?? '')
  if (answer === null) return
  try {
    await fetch('/api/convo/rename', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name, title: answer }),
    })
  } catch {}
}

/** The strip is never empty (#chat-tabs-park): the assistant's chip has no close control, so
 *  every other chip can close. With no assistant, the last chip stays. */
const canClose = () => assistantOn || tabOrder.length > 1

/** #chat-tabs-park: parks a tab immediately, ahead of the five-tab cap. If it was the active
 *  tab, switches to whichever remaining visible tab was touched most recently, and to the
 *  assistant when none remains. `main` closes like any other tab. */
function closeTab(name) {
  if (!tabOrder.includes(name) || !canClose()) return
  const wasActive = name === activeName
  parkTab(name)
  if (wasActive) {
    const next = [...tabOrder].sort((a, b) => (tabs.get(b)?.lastTouch ?? 0) - (tabs.get(a)?.lastTouch ?? 0))[0]
    switchTo(next ?? ASSISTANT)
  }
}

/** Marks a tab as recently used, so it is not the next one #chat-tabs-park evicts. */
function touch(name) {
  const tab = tabs.get(name)
  if (!tab) return
  tab.lastTouch = Date.now()
  saveTabsState()
}

/** #chat-tabs-park: a tab is busy while its turn runs (thinking, running, writing), while an
 *  ask waits for an answer, while next-step offers wait for a click, and while a background
 *  agent it launched runs. A busy tab is never parked. */
const isBusy = (tab) => isRunning(tab) || needsPerson(tab)

/** Parks the least recently touched idle tab, again and again, until the strip is at the cap
 *  or no idle tab is left. `keep` is never parked. If every other tab is busy, the strip runs
 *  over the cap until one goes idle: renderTabStrip calls this on every status, background
 *  and offer change, so that moment is not missed. Returns whether a tab was parked. */
function parkOverCap(keep) {
  let parked = false
  while (tabOrder.length > MAX_VISIBLE_TABS) {
    const victim = tabOrder
      .filter((n) => n !== keep && !isBusy(tabs.get(n)))
      .sort((a, b) => (tabs.get(a)?.lastTouch ?? 0) - (tabs.get(b)?.lastTouch ?? 0))[0]
    if (!victim) break
    moveToParked(victim)
    parked = true
  }
  if (parked) saveTabsState()
  return parked
}

/** A tab may just have gone idle: its turn ended, its ask was answered, its offer was used or
 *  its background agent stopped. A strip over the cap parks down to five, then repaints. The
 *  tab in view is never the one parked. */
function settleTabs() {
  if (tabsReady) parkOverCap(activeName)
  renderTabStrip()
}

/** Adds a tab to the visible strip. Over the cap of five, the least-recently-touched other
 *  tab is parked — never the one just added, and never a busy one. #chat-tabs-park */
function addTabToStrip(name) {
  touch(name)
  if (name === ASSISTANT || tabOrder.includes(name)) return
  tabOrder.push(name)
  parkOverCap(name)
  saveTabsState()
  renderTabStrip()
}

function moveToParked(name) {
  if (name === ASSISTANT) return
  tabOrder = tabOrder.filter((n) => n !== name)
  if (!parkedOrder.includes(name)) parkedOrder.push(name)
  fetch('/api/convo/park', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) })
}

function parkTab(name) {
  moveToParked(name)
  saveTabsState()
  renderTabStrip()
}

/** Puts a parked tab back on the strip. switchTo calls this for every way of reaching a
 *  parked tab — the ⋯ menu, a shift+click on its card, the dead-bar's switch link — so none
 *  of them can focus a tab that is still listed as parked. #chat-tabs-open, #chat-tabs-park. */
function unparkTab(name) {
  parkedOrder = parkedOrder.filter((n) => n !== name)
  // Back on the strip, so its child is no longer #chat-tabs-reap's to sweep.
  fetch('/api/convo/unpark', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) })
  addTabToStrip(name)
}

/** #chat-tabs-clear: `oldName` leaves the strip for the list and `newName` takes its place, so
 *  the positions of the other chips do not move. `main` keeps its name through a clear: its
 *  old conversation is then the archived one, which is only added to the list. */
function replaceTab(oldName, newName) {
  const prev = tabs.get(oldName)
  // The stream can name the new conversation before this call returns, so the tab may exist
  // without a home. The replacement takes the home and the open card of the tab it replaces,
  // and the map stays where the person was looking.
  const tab = ensureTab(newName, prev?.home ?? null)
  if (prev?.at && newName !== oldName) tab.at = prev.at
  tab.title = ''
  tab.lastTouch = Date.now()
  ensureTab(oldName)
  parkedOrder = parkedOrder.filter((n) => n !== newName)
  if (!parkedOrder.includes(oldName)) parkedOrder.push(oldName)
  // A clear of the assistant keeps its name, and its chip is pinned, not on the order.
  if (newName !== ASSISTANT && !tabOrder.includes(newName)) {
    const at = tabOrder.indexOf(oldName)
    tabOrder.splice(at < 0 ? tabOrder.length : at, 0, newName)
  }
  tabOrder = tabOrder.filter((n) => n !== oldName)
  saveTabsState()
  renderTabStrip()
}

/** #chat-tabs-open: shift+click forks and focuses. A plain click still navigates — see the
 *  document click handler below, which only reaches here when shift is held. */
async function forkAt(fromName, atCard) {
  // #chat-tabs-open: a fork always forks, also on a card that another tab has as its home.
  // The strip and the menu are how a person returns to an existing tab.
  try {
    const res = await fetch('/api/convo/fork', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ from: fromName, atCard }),
    })
    const out = await res.json()
    if (!out.ok) throw new Error(out.error)
    ensureTab(out.name, atCard)
    addTabToStrip(out.name)
    await switchTo(out.name)
  } catch (err) {
    alert(`werk could not fork this conversation: ${err.message}`)
  }
}

/** #chat-tabs-open: always a new tab, also when a tab already has `atCard` as its
 *  home — a switch would show an old conversation with its history. */
async function startEmptyAt(atCard) {
  try {
    const res = await fetch('/api/convo/new', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ atCard }),
    })
    const out = await res.json()
    if (!out.ok) throw new Error(out.error)
    ensureTab(out.name, atCard)
    addTabToStrip(out.name)
    await switchTo(out.name)
  } catch (err) {
    alert(`werk could not start an empty conversation: ${err.message}`)
  }
}

/** Whichever tab is active — a fresh fork, a keyboard jump, a click in the "…" menu — its
 *  chip must be visible on the strip, not scrolled off past #tab-scroll's edge. */
function scrollActiveTabIntoView() {
  tabChips.querySelector(`[data-tab="${CSS.escape(activeName)}"]`)?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
}

/** #chat-tabs-follow: the conversation owns the card. Focusing a tab moves the map to
 *  wherever that conversation last was — home, if it never sent a turn. */
async function switchTo(name) {
  if (!tabs.has(name)) ensureTab(name)
  if (parkedOrder.includes(name)) unparkTab(name)
  if (!tabs.get(name).loaded) await hydrateTab(name)
  deadNotices.delete(name)
  renderDeadBar()
  if (activeName === name) {
    renderTabStrip()
    scrollActiveTabIntoView()
    return
  }
  const prev = tabs.get(activeName)
  if (prev) {
    prev.logEl.hidden = true
    prev.pending = pending
  }
  activeName = name
  touch(name)
  const tab = tabs.get(name)
  tab.logEl.hidden = false
  // #chat-scroll: a hidden log has no height, so only now can it scroll to the end.
  tab.logEl.scrollTop = tab.logEl.scrollHeight
  // #chat-assistant-topics: a view of one topic stays with the assistant's tab.
  topicFilter.paint()
  chatInput.value = tab.draft
  pending = tab.pending
  renderShots()
  paintStatusUI(tab.status)
  askList.render()
  if (tab.model) setModelSelect(tab.model)
  if (tab.context) renderContextFill(tab.context)
  saveTabsState()
  renderTabStrip()
  scrollActiveTabIntoView()
  const at = tab.at ?? tab.home ?? HOME
  // In another view the map card moves without a history entry. The map shows it on return.
  if (routeView() === 'map' && mapCard !== at) navigate(pathFor('map', at))
  else {
    mapCard = at
    render()
  }
}

function dropStaleTab(name) {
  tabOrder = tabOrder.filter((n) => n !== name)
  parkedOrder = parkedOrder.filter((n) => n !== name)
  const tab = tabs.get(name)
  tab?.logEl.remove()
  tabs.delete(name)
  if (activeName === name) activeName = tabOrder[0] ?? (assistantOn ? ASSISTANT : 'main')
}

/** Fetches one conversation's transcript fresh — used the first time a tab is shown, and
 *  again after its turn ends so a newly created card reference becomes a link. */
async function hydrateTab(name) {
  const tab = ensureTab(name)
  // #chat-scroll: a rebuild of a log the person already reads keeps their place. Only
  // a log that was at its end, or has never been shown, goes to the end.
  const res = await fetch(`/api/chat/history?convo=${encodeURIComponent(name)}`)
  // The server has no such conversation: the saved tab is stale, so it leaves the strip.
  if (res.status === 404) return dropStaleTab(name)
  const { messages, status, model, context, background } = await res.json()
  const stayAt = tab.loaded && name === activeName && !atBottomOf(tab.logEl) ? tab.logEl.scrollTop : null
  tab.logEl.innerHTML = ''
  tab.bubbles.clear()
  tab.toolGroup = null
  tab.turnEls.clear()
  tab.openTurns = []
  addAll(tab, messages)
  tab.status = status ?? { state: 'idle' }
  if (!turnRunning(tab.status)) {
    endAllTurns(tab)
    endOpenCalls(tab, Date.parse(messages.at(-1)?.at) || Date.now())
  }
  paintEmpty(tab)
  tab.model = model
  tab.context = context
  tab.background = background ?? []
  tab.dead = tab.status.state === 'dead'
  tab.wasRunning = turnRunning(tab.status)
  tab.loaded = true
  if (name === ASSISTANT) {
    if (!turnRunning(tab.status)) topicFilter.settle()
    topicFilter.paint()
    topicFilter.reload()
  }
  if (name === activeName) {
    tab.logEl.scrollTop = stayAt ?? tab.logEl.scrollHeight
    paintStatusUI(tab.status)
    if (model) setModelSelect(model)
    if (context) renderContextFill(context)
  }
}

// ---------- pasted screenshots ----------
// The image is written next to the transcript and the agent opens it with Read.
// A `[Image #1]` token marks where in the message it belongs, as Claude Code does.

const shots = el('shots')
let pending = []

// #werk-chat-turn-name-page: t, the send time in base 36, a dash, and the count of messages
// this page has sent. Only letters, digits and a dash, so the server takes it.
let sentCount = 0
const turnName = () => `t${Date.now().toString(36)}-${++sentCount}`

const token = (i) => `[Image #${i + 1}]`

function renderShots() {
  shots.innerHTML = pending
    .map((s, i) => {
      const thumb = s.name ? `<img src="${BASE}/api/image?name=${encodeURIComponent(s.name)}" alt="">` : `<span class="spin"></span>`
      return `<span class="shot${s.name ? '' : ' loading'}">${thumb}
        <span class="shot-n">${token(i)}</span>
        <button type="button" data-drop="${i}" title="Remove">×</button></span>`
    })
    .join('')
}

function insertAtCaret(text) {
  const start = chatInput.selectionStart ?? chatInput.value.length
  const end = chatInput.selectionEnd ?? start
  chatInput.value = chatInput.value.slice(0, start) + text + chatInput.value.slice(end)
  const caret = start + text.length
  chatInput.setSelectionRange(caret, caret)
  chatInput.focus()
}

/** Drop the removed token, then close the gap so the numbers stay 1..n. */
function renumber(removed) {
  chatInput.value = chatInput.value
    .replace(new RegExp(`\\[Image #${removed + 1}\\]\\s?`, 'g'), '')
    .replace(/\[Image #(\d+)\]/g, (m, n) => (Number(n) > removed + 1 ? `[Image #${Number(n) - 1}]` : m))
}

shots.addEventListener('click', (e) => {
  const drop = e.target.closest('[data-drop]')
  if (!drop) return
  const i = Number(drop.dataset.drop)
  pending.splice(i, 1)
  renumber(i)
  renderShots()
})

async function upload(file) {
  const holder = { name: '', path: '' }
  // The tab's own list: a switch while the upload runs must not lose or move the image.
  const list = pending
  list.push(holder)
  insertAtCaret(`${token(pending.length - 1)} `)
  renderShots()
  try {
    const res = await fetch('/api/upload', { method: 'POST', headers: { 'content-type': file.type }, body: file })
    const out = await res.json()
    if (!out.ok) throw new Error(out.error)
    Object.assign(holder, { name: out.name, path: out.path })
  } catch (err) {
    const i = list.indexOf(holder)
    if (i >= 0) {
      list.splice(i, 1)
      if (list === pending) renumber(i)
    }
    alert(`werk could not attach the image: ${err.message}`)
  }
  renderShots()
}

function imagesFrom(items) {
  return [...(items ?? [])].filter((i) => i.type?.startsWith('image/')).map((i) => (i.getAsFile ? i.getAsFile() : i))
}

chatInput.addEventListener('paste', (e) => {
  const files = imagesFrom(e.clipboardData?.items).filter(Boolean)
  if (files.length === 0) return
  e.preventDefault()
  files.forEach(upload)
})

for (const type of ['dragover', 'drop']) {
  el('chat').addEventListener(type, (e) => {
    e.preventDefault()
    el('chat').classList.toggle('dropping', type === 'dragover')
    if (type === 'drop') imagesFrom(e.dataTransfer?.files).forEach(upload)
  })
}
el('chat').addEventListener('dragleave', () => el('chat').classList.remove('dropping'))

// ---------- the `/` and `#` menu ----------
// `/` matches a skill or command, project and user, plus the CLI's own built-ins. Fetched
// once: the list changes only when a skill is added, never mid-keystroke. `#` matches a
// card on the map, read live from G since cards change every turn.

const cmdMenu = el('cmd-menu')
let COMMANDS = []
let cmdMatches = []
let cmdSel = 0
let cmdToken = null

async function loadCommands() {
  COMMANDS = await (await fetch('/api/commands')).json()
}

/** The start and end of the line the caret sits on — a token never crosses a line break. */
function currentLine(caret) {
  const value = chatInput.value
  const lineStart = value.lastIndexOf('\n', caret - 1) + 1
  const nlAfter = value.indexOf('\n', lineStart)
  return { lineStart, lineEnd: nlAfter === -1 ? value.length : nlAfter }
}

/**
 * The `/word` or `#word` run ending at the caret, wherever it sits on the line — not only
 * at the line's start. A backtick right before the trigger character marks inline code,
 * as in `` `/foo` `` or `` `#bar` ``, so the menu stays closed there.
 */
function triggerToken() {
  const value = chatInput.value
  const caret = chatInput.selectionStart
  const { lineStart } = currentLine(caret)
  let start = caret
  while (start > lineStart && !/\s/.test(value[start - 1])) start--
  const word = value.slice(start, caret)
  const triggerChar = word[0]
  if (triggerChar !== '/' && triggerChar !== '#') return null
  if (value[start - 1] === '`') return null
  // #chat-composer-menus: a second slash, hash or backtick means a path or a token,
  // not a request for a menu.
  if (/[/#`]/.test(word.slice(1))) return null
  return { kind: triggerChar === '/' ? 'command' : 'card', query: word.slice(1), start, end: caret }
}

/** Command matches, shaped for the shared menu renderer. */
function matchCommands(query) {
  const q = query.toLowerCase()
  return COMMANDS.filter((c) => c.name.toLowerCase().startsWith(q))
    .slice(0, 20)
    .map((c) => ({ label: `/${c.name}`, desc: c.description, badge: c.badge }))
}

/**
 * Card matches, shaped for the shared menu renderer. #chat-composer-menus: ids first, in
 * the header search's order with the exact id first; then cards whose title holds the text.
 * A bare hash lists nothing. The list is cut at the header search's limit, 12.
 */
function matchCards(query) {
  const q = query.toLowerCase()
  if (!q || !G) return []
  const byId = searchHits(`#${query}`)
  const seen = new Set(byId.map((n) => n.id))
  const byTitle = G.nodes.filter((n) => !seen.has(n.id) && titleOf(n).toLowerCase().includes(q))
  return [...byId, ...byTitle].slice(0, 12).map((n) => ({ label: `#${n.id}`, desc: titleOf(n), badge: n.kind }))
}

function closeCmdMenu() {
  cmdMenu.hidden = true
  cmdMatches = []
  cmdSel = 0
  cmdToken = null
}

/**
 * A clone of the textarea, off-screen, used only to measure where the caret would fall in
 * pixels — a textarea cannot answer that itself. Its font, padding and width must match
 * exactly, or the line the caret wraps to would come out wrong.
 */
const caretMirror = document.createElement('div')
caretMirror.style.cssText =
  'position:fixed;visibility:hidden;white-space:pre-wrap;word-wrap:break-word;overflow-wrap:break-word;pointer-events:none;top:0;left:0'
document.body.append(caretMirror)
const MIRROR_PROPS = [
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'paddingLeft',
  'borderTopWidth',
  'borderRightWidth',
  'borderBottomWidth',
  'borderLeftWidth',
  'fontFamily',
  'fontSize',
  'fontWeight',
  'lineHeight',
  'letterSpacing',
]

/** Where the caret sits, in pixels relative to the composer — the box cmd-menu positions in. */
function caretPixels() {
  const inputRect = chatInput.getBoundingClientRect()
  const composerRect = el('chat-composer').getBoundingClientRect()
  const cs = getComputedStyle(chatInput)
  for (const prop of MIRROR_PROPS) caretMirror.style[prop] = cs[prop]
  // Set from the rendered box, not the computed 'width', which reports the content width
  // even under box-sizing: border-box — matching that here would wrap a line too early.
  caretMirror.style.boxSizing = 'border-box'
  caretMirror.style.width = `${inputRect.width}px`
  caretMirror.style.left = `${inputRect.left}px`
  caretMirror.style.top = `${inputRect.top}px`
  caretMirror.textContent = chatInput.value.slice(0, chatInput.selectionStart)
  const marker = document.createElement('span')
  marker.textContent = '​'
  caretMirror.append(marker)
  const markerRect = marker.getBoundingClientRect()
  return {
    top: markerRect.top - composerRect.top - chatInput.scrollTop,
    left: markerRect.left - composerRect.left,
  }
}

function positionCmdMenu() {
  const { top, left } = caretPixels()
  const composerWidth = el('chat-composer').getBoundingClientRect().width
  const width = cmdMenu.getBoundingClientRect().width
  cmdMenu.style.setProperty('--x', `${Math.max(0, Math.min(left, composerWidth - width - 8))}px`)
  cmdMenu.style.setProperty('--y', `${top}px`)
}

function renderCmdMenu() {
  cmdMenu.hidden = false
  cmdMenu.innerHTML = cmdMatches.length
    ? cmdMatches
        .map(
          (c, i) => `<div class="cmd-item${i === cmdSel ? ' sel' : ''}" data-pick="${i}">
            <span class="name">${esc(c.label)}</span>
            <span class="desc">${esc(c.desc)}</span>
            <span class="badge">${esc(c.badge)}</span>
          </div>`,
        )
        .join('')
    : `<div class="cmd-empty">No match</div>`
  positionCmdMenu()
}

function updateCmdMenu() {
  const tok = triggerToken()
  if (tok === null) {
    closeCmdMenu()
    return
  }
  cmdToken = tok
  cmdMatches = tok.kind === 'command' ? matchCommands(tok.query) : matchCards(tok.query)
  cmdSel = 0
  renderCmdMenu()
}

/** Replace the `/word` or `#word` token with the picked match, leaving the rest of the line alone. */
function pickMatch(i) {
  const m = cmdMatches[i]
  if (!m || !cmdToken) return
  const value = chatInput.value
  const { start, end } = cmdToken
  const insert = `${m.label} `
  chatInput.value = value.slice(0, start) + insert + value.slice(end)
  const caret = start + insert.length
  chatInput.setSelectionRange(caret, caret)
  closeCmdMenu()
  chatInput.focus()
}

// Keeps the textarea focused: without this, the button's own focus/blur cycle would close
// the menu (via the input's blur) before the click below ever fires.
cmdMenu.addEventListener('mousedown', (e) => e.preventDefault())
cmdMenu.addEventListener('click', (e) => {
  const item = e.target.closest('[data-pick]')
  if (item) pickMatch(Number(item.dataset.pick))
})

chatInput.addEventListener('input', updateCmdMenu)
// #chat-tabs-follow: a draft belongs to its tab, so it must survive a switch away and back.
chatInput.addEventListener('input', () => {
  const tab = tabs.get(activeName)
  if (tab) tab.draft = chatInput.value
})
// The mousedown above only covers a click on the menu itself; a click anywhere else in
// the page still blurs the textarea, and the menu must not outlive that.
chatInput.addEventListener('blur', closeCmdMenu)

/** Puts text in the composer for the person to edit. It never sends. A draft already there
 *  stays: the text goes after it, on a new line. */
function fillComposer(text) {
  chatInput.value = chatInput.value.trim() ? `${chatInput.value.replace(/\s+$/, '')}\n${text}` : text
  const tab = tabs.get(activeName)
  if (tab) tab.draft = chatInput.value
  chatInput.focus()
  chatInput.setSelectionRange(chatInput.value.length, chatInput.value.length)
}

el('chat-composer').addEventListener('submit', async (e) => {
  e.preventDefault()
  // #ui-unreachable: a message that cannot reach the server stays in the composer.
  if (unreachable) return
  const text = chatInput.value.trim()
  const images = pending.filter((p) => p.path).map((p) => p.path)
  if (!text && images.length === 0) return
  const typed = chatInput.value
  const held = pending
  const convo = activeName
  chatInput.value = ''
  const tab = tabs.get(activeName)
  if (tab) tab.draft = ''
  pending = []
  if (tab) tab.pending = pending
  renderShots()
  closeCmdMenu()
  paintStatusUI({ state: 'thinking' })
  // #chat-turns: the turn is named here, when the message is sent.
  const reason = await postChat({ text, images, card: chatCard(), convo, turn: turnName(), topic: topicFilter.sendTo() })
  if (reason === null) return
  // #chat-pane-refused: the message never entered the log. Its text and images go back.
  const back = tabs.get(convo)
  if (convo === activeName) {
    chatInput.value = chatInput.value ? `${typed}\n${chatInput.value}` : typed
    pending = [...held, ...pending]
    renderShots()
    paintStatusUI(back?.status ?? { state: 'idle' })
  }
  if (back) back.draft = convo === activeName ? chatInput.value : `${typed}${back.draft ? `\n${back.draft}` : ''}`
  showToast(`Message not sent: ${reason}`)
})

// ---------- #chat-pane-refused ----------
/** One send to the server. Null when it took the message, else the reason it did not. */
async function postChat(body) {
  try {
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (res.ok) return null
    const said = await res.json().catch(() => null)
    return said?.error ? String(said.error) : `the server answered ${res.status}`
  } catch {
    return 'server not reachable'
  }
}

/** #chat-assistant-topics: a message that a control sends from the view of a topic belongs to
 *  that topic too. Only the assistant has topics.
 * @param {string} convo
 */
const topicFor = (convo) => (convo === ASSISTANT ? topicFilter.sendTo() : undefined)

/** #ui-accept-refusal: the server's refusal of an accept, sent to the chat tab in use as a
 *  message from the person. Null when the chat took it, else the reason it did not. */
async function sendRefusalToChat(id, refusal) {
  const convo = activeName
  const text = `I pressed ✓ on #${id} and werk refused the accept:\n\n${refusal}\n\nHelp me resolve it.`
  paintStatusUI({ state: 'thinking' })
  const reason = await postChat({ text, images: [], card: chatCard(), convo, turn: turnName(), topic: topicFor(convo) })
  if (reason !== null) paintStatusUI(tabs.get(convo)?.status ?? { state: 'idle' })
  return reason
}

/** #chat-proposer-told: the cards each conversation has had accepted while one of its
 *  proposals was still pending, held until none is. The person's messages do not clear it. */
let proposerHeld = {}

/** One message from the map to a tab, so its agent goes on with no typing. */
function sendMapMessage(convo, tab, text) {
  if (convo === activeName) paintStatusUI({ state: 'thinking' })
  postChat({ text, images: [], card: chatCard(), convo, turn: turnName(), via: 'map', topic: topicFor(convo) }).then((reason) => {
    if (reason === null) return
    if (convo === activeName) paintStatusUI(tab.status ?? { state: 'idle' })
    showToast(`Message not sent: ${reason}`)
  })
}

/** #chat-proposer-told: a ✓ tells the conversation that proposed each accepted card, whichever
 *  tab is open. `proposals` is the server's answer: the proposals the ✓ took and the ones still
 *  pending. Returns the cards that each conversation's proposals cover. */
function tellProposers(proposals) {
  if (!proposals) return {}
  const out = proposerTold({ told: proposals.told ?? [], pending: proposals.pending ?? [], held: proposerHeld })
  proposerHeld = out.held
  for (const { convo, ids } of out.send) {
    const tab = tabs.get(convo)
    if (!tab) continue
    for (const o of tab.mapOffer ?? []) if (o.op === 'accept' && ids.includes(o.id)) o.done = o.told = true
    sendMapMessage(convo, tab, `accepted ${ids.map((id) => `#${id}`).join(', ')}`)
  }
  return out.owned
}

/** #chat-next-map-answer: a ✓ or ✕ that succeeded marks the cards it took as done in every
 *  tab whose latest offer names them. A tab whose whole offer is done gets one message from
 *  the person, so its agent goes on with no typing. An action no offer names sends nothing.
 *  A card that a conversation proposed is answered by #chat-proposer-told instead. */
function answerMapOffers(op, ids, proposals) {
  const owned = op === 'accept' ? tellProposers(proposals) : {}
  for (const [convo, tab] of tabs) {
    const offer = tab.mapOffer ?? []
    let hit = false
    for (const o of offer) if (o.op === op && !o.done && ids.includes(o.id) && !owned[convo]?.includes(o.id)) hit = o.done = true
    if (!hit || offer.some((o) => !o.done)) continue
    tab.mapOffer = []
    const said = (verb) =>
      offer
        .filter((o) => o.op === verb && !o.told)
        .map((o) => `#${o.id}`)
        .join(', ')
    const text = [said('accept') && `accepted ${said('accept')}`, said('remove') && `removed ${said('remove')}`].filter(Boolean).join('; ')
    sendMapMessage(convo, tab, text)
  }
}

const TOAST_MS = 5000
let toastTimer = null
/** A line at the bottom of the pane that fades after a few seconds. */
function showToast(text) {
  clearTimeout(toastTimer)
  chatToast.textContent = `⚠ ${text}`
  chatToast.title = text
  chatToast.hidden = false
  chatToast.classList.remove('fading')
  void chatToast.offsetWidth
  chatToast.classList.add('fading')
  toastTimer = setTimeout(() => {
    chatToast.hidden = true
    chatToast.classList.remove('fading')
  }, TOAST_MS)
}

// #chat-tabs-fork: the fork's first line jumps to the parent tab, at the message that
// was last when the fork was made. A message past the 200-line history window is not in the
// DOM, so the jump then only switches tabs.
document.addEventListener('click', async (e) => {
  const btn = e.target.closest('.fork-jump')
  if (!btn) return
  await switchTo(btn.dataset.convo)
  const target = tabs.get(btn.dataset.convo)?.logEl.querySelector(`[data-at="${CSS.escape(btn.dataset.at)}"]`)
  if (!target) return
  target.scrollIntoView({ block: 'center', behavior: 'smooth' })
  target.classList.remove('fork-point')
  void target.offsetWidth
  target.classList.add('fork-point')
})

// #chat-next-button: a click sends the reply as a normal message. It goes straight to
// /api/chat, so a draft in the composer and its pending images stay where they are. The
// message records that a button sent it, which #chat-next-clicks counts.
document.addEventListener('click', async (e) => {
  const btn = e.target.closest('.next-btn')
  if (!btn) return
  const text = btn.dataset.say
  for (const b of btn.parentElement.querySelectorAll('.next-btn')) b.disabled = true
  const tab = tabs.get(activeName)
  const hadOffer = Boolean(tab?.offer)
  if (tab?.offer) {
    tab.offer = false
    settleTabs()
  }
  paintStatusUI({ state: 'thinking' })
  const convo = activeName
  const topic = topicFilter.sendTo()
  const reason = await postChat({ text, images: [], card: chatCard(), convo, turn: turnName(), via: 'button', topic })
  if (reason === null) return
  // #chat-pane-refused: the reply never entered the log, so it goes to the composer, and the
  // offer's buttons work again.
  for (const b of btn.parentElement?.querySelectorAll('.next-btn') ?? []) b.disabled = false
  if (tab && hadOffer) {
    tab.offer = true
    settleTabs()
  }
  if (convo === activeName) {
    fillComposer(text)
    paintStatusUI(tabs.get(convo)?.status ?? { state: 'idle' })
  }
  showToast(`Message not sent: ${reason}`)
})

chatInput.addEventListener('keydown', (e) => {
  if (!cmdMenu.hidden) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!cmdMatches.length) return
      cmdSel = (cmdSel + (e.key === 'ArrowDown' ? 1 : -1) + cmdMatches.length) % cmdMatches.length
      renderCmdMenu()
      return
    }
    if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') {
      e.preventDefault()
      pickMatch(cmdSel)
      return
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      closeCmdMenu()
      return
    }
  }
  // Cmd+Enter belongs to the approval bar. Without this guard one keystroke both sends the
  // message and allows the pending call, because the two handlers sit on different targets.
  if (e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.ctrlKey) {
    e.preventDefault()
    e.target.form.requestSubmit()
  }
})

/** The chip above the composer names the card the next message will carry. */
function renderContext() {
  const id = chatCard()
  const n = node(id)
  el('context').innerHTML = n
    ? `<span class="chip">#${esc(id)}</span><span class="chip-title">${esc(titleOf(n))}</span>`
    : id === HOME
      ? '<span class="chip-title">Home</span>'
      : ''
}

// ---------- the resizable divider ----------
const grip = el('grip')
grip.addEventListener('pointerdown', (e) => {
  grip.setPointerCapture(e.pointerId)
  const move = (ev) => {
    const width = Math.min(760, Math.max(300, innerWidth - ev.clientX))
    document.documentElement.style.setProperty('--chat-w', `${width}px`)
  }
  const up = () => {
    removeEventListener('pointermove', move)
    removeEventListener('pointerup', up)
    localStorage.setItem('chat-w', getComputedStyle(document.documentElement).getPropertyValue('--chat-w'))
  }
  addEventListener('pointermove', move)
  addEventListener('pointerup', up)
})
const savedWidth = localStorage.getItem('chat-w')
if (savedWidth) document.documentElement.style.setProperty('--chat-w', savedWidth)

// ---------- jump ----------
const jump = el('jump')
const results = el('results')
let sel = 0

/**
 * #ui-search: a leading # matches ids only — the exact id, then ids that start with the
 * query, then ids that contain it. Without the #, every word of the card can match.
 */
function searchHits(raw) {
  const byId = raw.startsWith('#')
  const q = (byId ? raw.slice(1) : raw).toLowerCase()
  if (!q) return []
  if (!byId) return G.nodes.filter((n) => `${n.id} ${titleOf(n)} ${n.why ?? ''} ${n.finding ?? ''}`.toLowerCase().includes(q))
  const rank = (id) => (id === q ? 0 : id.startsWith(q) ? 1 : id.includes(q) ? 2 : 3)
  return G.nodes
    .filter((n) => rank(n.id.toLowerCase()) < 3)
    .sort((a, b) => rank(a.id.toLowerCase()) - rank(b.id.toLowerCase()) || a.id.localeCompare(b.id))
}

/**
 * #ui-search: a card's dot takes its status color, red when stale. A postponed card's dot
 * is split on the diagonal, status color and grey. Other kinds have no status: the dot takes
 * the kind color.
 */
function dotClass(n) {
  if (n.kind !== 'card') return n.kind
  if (G.stale.has(n.id)) return 'stale'
  const status = n.status ?? 'open'
  return G.postponed.has(n.id) || G.postponedOrigins.has(n.id) ? `${status} postponed` : status
}

function search() {
  const hits = searchHits(jump.value.trim()).slice(0, 12)
  sel = 0
  results.hidden = hits.length === 0
  results.innerHTML = hits
    .map(
      (n, i) =>
        `<button data-go="${esc(n.id)}" class="${i === 0 ? 'sel' : ''}" title="${esc(n.kind)}">` +
        `<i class="dot ${dotClass(n)}"></i><span class="t">${esc(titleOf(n))}</span><small>${esc(n.id)}</small></button>`,
    )
    .join('')
}

jump.addEventListener('input', search)
jump.addEventListener('keydown', (e) => {
  const items = [...results.querySelectorAll('button')]
  if (e.key === 'Escape') {
    jump.value = ''
    results.hidden = true
    jump.blur()
  } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault()
    sel = Math.max(0, Math.min(items.length - 1, sel + (e.key === 'ArrowDown' ? 1 : -1)))
    items.forEach((b, i) => {
      b.classList.toggle('sel', i === sel)
    })
  } else if (e.key === 'Enter' && items[sel]) {
    go(items[sel].dataset.go)
  }
})

/** Opens a card on the map, from any view. */
function go(id) {
  navigate(pathFor('map', id))
  jump.value = ''
  results.hidden = true
  jump.blur()
}

/**
 * #ui-remove-btn: the three-answer confirmation for a card with children. Resolves
 * to true (children move up), false (the whole subtree goes), or null (cancel). Each answer
 * names its count, so the choice reads without opening the tree.
 */
function askRemoval(id, n, kids, up) {
  const direct = children(id).length
  const dlg = document.createElement('dialog')
  dlg.className = 'remove-dlg'
  dlg.innerHTML = `
    <p class="rd-q">Remove <b>${esc(titleOf(n))}</b>?</p>
    <p class="rd-note">The log keeps every card. Restore from the root card.</p>
    <div class="rd-btns">
      <button type="button" value="all" class="rd-all">Remove it and the ${kids} card(s) below it</button>
      ${up === undefined ? '' : `<button type="button" value="up" class="rd-up">Remove only this card — its ${direct} child card(s) move up to <b>${esc(up === HOME ? 'the top of the map' : titleOf(node(up)))}</b></button>`}
      <button type="button" value="cancel" class="rd-cancel">Cancel</button>
    </div>`
  document.body.append(dlg)
  return new Promise((resolve) => {
    let answer = null
    dlg.addEventListener('click', (e) => {
      const b = e.target.closest('button')
      if (e.target === dlg) dlg.close()
      if (!b) return
      answer = b.value === 'up' ? true : b.value === 'all' ? false : null
      dlg.close()
    })
    dlg.addEventListener('close', () => {
      dlg.remove()
      resolve(answer)
    })
    dlg.showModal()
    ;(dlg.querySelector('.rd-up') ?? dlg.querySelector('.rd-cancel')).focus()
  })
}

/**
 * How many proposed cards sit under a proposed card. A discard takes them — #map-ghost-carry.
 * @param {string} id
 * @returns {number}
 */
function ghostsBelow(id) {
  let count = 0
  for (const kid of children(id)) if (isGhost(kid)) count += 1 + ghostsBelow(kid)
  return count
}

function runRemoval(btn, id, up, reparent) {
  const verb = node(id)?.proposed ? 'discard' : 'remove'
  btn.disabled = true
  fetch('/api/node/remove', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id, reparent }),
  })
    .then((r) => r.json())
    .then((outcome) => {
      if (!outcome.ok) throw new Error(outcome.error)
      go(up)
      load()
      answerMapOffers('remove', [id, ...(outcome.removed ?? [])])
    })
    .catch((err) => {
      btn.disabled = false
      alert(`werk could not ${verb} ${id}: ${err.message}`)
    })
}

// #chat-tabs-open: shift+click forks at the card under the cursor and focuses it. A plain
// click still navigates — same target, only the modifier differs.
document.addEventListener('click', (e) => {
  if (e.shiftKey) {
    const ref = e.target.closest('a.ref')
    const goTarget = e.target.closest('[data-go]')
    const id = ref ? cardOfHref(ref.getAttribute('href')) : goTarget?.dataset.go
    if (id) {
      e.preventDefault()
      forkAt(activeName, id)
      return
    }
  }
  // #ui-routes: a card link opens the card on the map, from any view, without a page load.
  // A modified click keeps the browser's own behaviour: a new tab at the card's address.
  const link = e.target.closest('a[href]')
  const linked = link && cardOfHref(link.getAttribute('href'))
  if (linked && !e.defaultPrevented && !e.metaKey && !e.ctrlKey) {
    e.preventDefault()
    go(linked)
    return
  }
  const copy = e.target.closest('[data-copy]')
  if (copy) {
    navigator.clipboard?.writeText(`#${copy.dataset.copy}`)
    copy.textContent = 'copied'
    setTimeout(() => (copy.textContent = `#${copy.dataset.copy}`), 900)
    return
  }
  const locate = e.target.closest('[data-locate]')
  if (locate) {
    locateInGraph(locate.dataset.locate)
    return
  }
  // #ui-board-plan: the planning marker opens the subtree's plan card on the board.
  const toPlan = e.target.closest('[data-open-plan]')
  if (toPlan) {
    openPlan(toPlan.dataset.openPlan)
    setView('board')
    return
  }
  const locateDiagram = e.target.closest('[data-locate-diagram]')
  if (locateDiagram) {
    locateInDiagram(locateDiagram.dataset.locateDiagram)
    return
  }
  // #map-remove. Nothing leaves the log, so the only question worth asking is how many
  // cards go at once — a subtree removal is the one that can surprise you.
  // Only the card's own ✕: the × of the project list carries the same attribute.
  const remove = e.target.closest('#hero [data-remove]')
  if (remove) {
    const id = remove.dataset.remove
    const n = node(id)
    const kids = subtreeSize(id) - 1
    // An option or a source has no refines parent: the page lands on the card that holds it.
    const up = parent(id) ?? out(id, 'alternative_to')[0] ?? inc(id, 'supported_by')[0] ?? HOME
    // #ui-remove-btn: a card with children gets a third answer, the reparent the
    // server already runs. A plain card and a ghost keep the one confirm.
    if (!n?.proposed && kids > 0) {
      // A card with no parent has nowhere to send its children, so only the subtree answer shows — #ui-remove-btn.
      askRemoval(id, n, kids, parent(id)).then((reparent) => {
        if (reparent !== null) runRemoval(remove, id, up, reparent)
      })
      return
    }
    const below = n?.proposed ? ghostsBelow(id) : 0
    const question = n?.proposed
      ? below
        ? `Discard the proposed card "${titleOf(n)}" and the ${below} proposed card(s) below it? None of them entered the map.`
        : `Discard the proposed card "${titleOf(n)}"? It never entered the map.`
      : `Remove "${titleOf(n)}"?\nThe log keeps it. Restore from the root card.`
    if (!confirm(question)) return
    runRemoval(remove, id, up, false)
    return
  }
  const restore = e.target.closest('[data-restore]')
  if (restore) {
    const id = restore.dataset.restore
    restore.disabled = true
    fetch('/api/node/restore', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id }),
    })
      .then((r) => r.json())
      .then((outcome) => {
        if (!outcome.ok) throw new Error(outcome.error)
        go(id)
        load()
      })
      .catch((err) => {
        restore.disabled = false
        alert(`werk could not restore ${id}: ${err.message}`)
      })
    return
  }
  // #ui-build-resume: the same Resume and Restart the plan card on the board offers,
  // with the same confirmation for a restart.
  const resumeBtn = e.target.closest('[data-resume-subtree]')
  const restartBtn = e.target.closest('[data-restart-subtree]')
  if (resumeBtn || restartBtn) {
    const id = (resumeBtn ?? restartBtn).dataset[resumeBtn ? 'resumeSubtree' : 'restartSubtree']
    const run = resumeBtn ? resumeSubtree : restartSubtree
    ;(resumeBtn ?? restartBtn).disabled = true
    run(id)
      .then((err) => err && alert(`werk could not ${resumeBtn ? 'resume' : 'restart'} ${id}: ${err}`))
      .catch((err) => alert(`werk could not ${resumeBtn ? 'resume' : 'restart'} ${id}: ${err.message}`))
      .finally(() => paintBuildButton(id))
    return
  }
  const buildSubtree = e.target.closest('[data-build-subtree]')
  if (buildSubtree) {
    const id = buildSubtree.dataset.buildSubtree
    buildSubtree.disabled = true
    fetch('/api/subtree/build', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id }),
    })
      .then((r) => r.json())
      .then((outcome) => {
        if (!outcome.ok) throw new Error(outcome.error)
        paintBuildButton(id)
      })
      .catch((err) => {
        alert(`werk could not build ${id}: ${err.message}`)
        paintBuildButton(id)
      })
    return
  }
  const acceptChange = e.target.closest('[data-accept-change]')
  if (acceptChange) {
    const id = acceptChange.dataset.acceptChange
    acceptChange.disabled = true
    // The click redraws from its own answer. The `changed` stream event is a second
    // trigger, not the only one: a watcher that stopped firing must not hide the accept.
    fetch('/api/change/accept', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id }),
    })
      .then((r) => r.json())
      .then((outcome) => {
        if (!outcome.ok) throw Object.assign(new Error(outcome.error), { refusal: outcome.refusal === true })
        load()
        answerMapOffers('accept', [id, ...(outcome.accepted ?? [])], outcome)
      })
      .catch(async (err) => {
        acceptChange.disabled = false
        // #ui-accept-refusal: a refusal for a missing fact goes to the chat tab in use. The
        // warning shows only when that message is refused too, so the text is never lost.
        if (err.refusal) {
          if ((await sendRefusalToChat(id, err.message)) === null) return
        }
        alert(`werk could not accept ${id}: ${err.message}`)
      })
    return
  }
  const target = e.target.closest('[data-go]')
  if (target) go(target.dataset.go)
  else if (!e.target.closest('#jump')) results.hidden = true
})

// ---------- the graph view ----------
// A 2D tree centred on the selected card, with the card's other links in side columns. See
// #ui-graph-tree and #ui-graph-tree-links. The tree itself lives in graph-tree.js.

const viewToggle = el('view-toggle')
const mapView = el('map-view')
const graphView = el('graph-view')
const diagramView = el('diagram-view')

initGraphTree({
  root: el('graph-tree'),
  graph: () => G,
  openCard: go,
  classOf,
  titleOf: (id) => titleOf(node(id)),
  fallback: WHAT,
})

initGraphCanvas({
  root: el('graph-canvas'),
  graph: () => G,
  openCard: go,
  classOf,
  fallback: WHAT,
})

// The Graph view has two layouts: the focus tree and the canvas of the whole map
// (#ui-graph-canvas). The button group in its top left switches them, and the browser keeps
// the choice per project.
const graphModeEl = el('graph-mode')
const graphModeKey = projectKey('werk-graph-mode')
let graphMode = localStorage.getItem(graphModeKey) === 'canvas' ? 'canvas' : 'tree'

/** Mounts the layout `graphMode` names, focused on `id`, and unmounts the other one. */
function mountGraph(id) {
  for (const b of graphModeEl.querySelectorAll('button')) b.classList.toggle('active', b.dataset.mode === graphMode)
  el('graph-tree').hidden = graphMode !== 'tree'
  el('graph-canvas').hidden = graphMode !== 'canvas'
  if (graphMode === 'tree') {
    unmountGraphCanvas()
    mountGraphTree(id)
  } else {
    unmountGraphTree()
    mountGraphCanvas(id)
  }
}

function unmountGraph() {
  unmountGraphTree()
  unmountGraphCanvas()
}

graphModeEl.addEventListener('click', (e) => {
  const mode = e.target.closest('button')?.dataset.mode
  if (!mode || mode === graphMode) return
  graphMode = mode
  localStorage.setItem(graphModeKey, mode)
  // The layout that opens keeps the card the other one had in the centre.
  mountGraph(mode === 'canvas' ? graphTreeFocus() : canvasFocus())
})

/** The card the graph shows next. The locate button names one; otherwise the open map card. */
let graphPick = null

/** Called from the locate button on a card. Switches to the Graph view centred on that card. */
function locateInGraph(id) {
  graphPick = id
  setView('graph')
  selectGraphCard(id)
  selectCanvasCard(id)
  graphPick = null
}

// #vi-sysdiag-render decided grid over the hand-drawn SVG, the intent+resolver router,
// D2+TALA, and libavoid — see #ui-diagram-grid. #ui-diagram-grid then took
// the switcher away too: grid-full-minimal is the one diagram now, not one of several
// prototypes to flip between.
const diagramSvgInlineEl = el('diagram-svg-inline')
const diagramSourceEl = el('diagram-source')
const diagramDebugBtn = el('diagram-debug-btn')
const diagramScrollEl = el('diagram-scroll')
const diagramZoomEl = el('diagram-zoom')
const diagramZoomLevelEl = el('diagram-zoom-level')
const diagramPickedEl = el('diagram-picked')
const DIAGRAM_STYLE = 'grid-full-minimal'

// The SVG is fetched as text and inlined, not set as an <img src=...> — the bug-icon button
// toggles a <g id="debug-columns"> that already exists inside the file (render.ts always
// emits it, hidden), and an <img> is opaque to script, so its internal elements would
// otherwise be unreachable. The same inlining is what makes #ui-diagram-link's per-element
// data-cards attributes reachable at all.
let svgLoaded = false
async function mountDiagram() {
  if (svgLoaded) {
    applyDiagramZoom()
    return
  }
  svgLoaded = true

  const [svg, source] = await Promise.all([
    fetch(`/api/diagram-svg?style=${DIAGRAM_STYLE}`).then((r) => r.text()),
    fetch(`/api/diagram-source?style=${DIAGRAM_STYLE}`).then((r) => r.text()),
  ])
  diagramSvgInlineEl.innerHTML = svg
  diagramSourceCache = source
  const svgEl = diagramSvgInlineEl.querySelector('svg')
  if (svgEl) {
    // The authored size, kept before any zoom overwrites the width/height attributes. The
    // viewBox is what actually scales the drawing, so these two numbers are the only state
    // the zoom needs.
    diagramNatural = { w: Number(svgEl.getAttribute('width')), h: Number(svgEl.getAttribute('height')) }
  }
  applyDiagramDebug()
  applyDiagramZoom()
  if (pendingDiagramLocate) {
    const id = pendingDiagramLocate
    pendingDiagramLocate = null
    locateInDiagram(id)
  }
}

// ---------- #ui-diagram-zoom: fit by default, 100% as the ceiling ----------
// The whole 2586x1303 drawing never fits a pane at 1:1, and the first thing anyone wants from
// an architecture picture is the shape of the whole thing. So the default is "fit", and 100%
// is the top of the range, not the start of it — zooming in past the authored size would only
// blur text the resolver already sized exactly (#ui-diagram-metrics).
const DIAGRAM_ZOOM_MIN = 0.15
let diagramNatural = { w: 0, h: 0 }
/** Either the string 'fit' or an explicit scale between DIAGRAM_ZOOM_MIN and 1. */
let diagramZoom = 'fit'

function diagramFitScale() {
  if (!diagramNatural.w || !diagramNatural.h) return 1
  const pad = 40 // .diagram-scroll's own padding, both sides
  const availW = diagramScrollEl.clientWidth - pad
  const availH = diagramScrollEl.clientHeight - pad
  if (availW <= 0 || availH <= 0) return 1
  return Math.max(DIAGRAM_ZOOM_MIN, Math.min(1, availW / diagramNatural.w, availH / diagramNatural.h))
}

function diagramScale() {
  return diagramZoom === 'fit' ? diagramFitScale() : diagramZoom
}

function applyDiagramZoom() {
  const svgEl = diagramSvgInlineEl.querySelector('svg')
  if (!svgEl || !diagramNatural.w) return
  const scale = diagramScale()
  // Resizing the <svg> element, not a CSS transform: the viewBox then re-rasterises every
  // stroke and glyph at the new size, so text stays sharp instead of being scaled bitmap.
  svgEl.setAttribute('width', String(Math.round(diagramNatural.w * scale)))
  svgEl.setAttribute('height', String(Math.round(diagramNatural.h * scale)))
  const fit = diagramFitScale()
  diagramZoomLevelEl.textContent = diagramZoom === 'fit' ? `fit ${Math.round(fit * 100)}%` : `${Math.round(scale * 100)}%`
  diagramZoomEl.querySelector('[data-zoom="in"]').disabled = scale >= 1 - 1e-6
  diagramZoomEl.querySelector('[data-zoom="out"]').disabled = scale <= DIAGRAM_ZOOM_MIN + 1e-6
}

function setDiagramZoom(next) {
  diagramZoom = next === 'fit' ? 'fit' : Math.max(DIAGRAM_ZOOM_MIN, Math.min(1, next))
  applyDiagramZoom()
}

diagramZoomEl.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-zoom]')
  if (!b) return
  if (b.dataset.zoom === 'toggle') return setDiagramZoom(diagramZoom === 'fit' ? 1 : 'fit')
  const step = b.dataset.zoom === 'in' ? 1.25 : 1 / 1.25
  setDiagramZoom(diagramScale() * step)
})

// Ctrl/Cmd + wheel is the zoom gesture every map and drawing tool already uses. A plain
// wheel keeps scrolling the pane, which is what it does at 100%.
diagramScrollEl.addEventListener(
  'wheel',
  (e) => {
    if (!e.ctrlKey && !e.metaKey) return
    e.preventDefault()
    setDiagramZoom(diagramScale() * (e.deltaY < 0 ? 1.1 : 1 / 1.1))
  },
  { passive: false },
)

new ResizeObserver(() => {
  if (diagramZoom === 'fit') applyDiagramZoom()
}).observe(diagramScrollEl)

// ---------- #ui-diagram-link: the two-way link between a map card and this picture ----------
// #ui-diagram-file wrote the card ids onto the diagram for one reason — "why is this box
// here". This is that question answered in both directions: the map's ▦ button marks every
// element a card shaped, and clicking an element lists the cards that shaped it.
let pendingDiagramLocate = null

/** Every node and edge group whose data-cards list names this map card. */
function diagramElementsFor(cardId) {
  return [...diagramSvgInlineEl.querySelectorAll('[data-cards]')].filter((g) =>
    (g.getAttribute('data-cards') || '').split(',').some((c) => c === cardId),
  )
}

function clearDiagramMarks() {
  for (const g of diagramSvgInlineEl.querySelectorAll('.wd-hit,.wd-sel')) g.classList.remove('wd-hit', 'wd-sel')
}

function hideDiagramPicked() {
  diagramPickedEl.hidden = true
  diagramPickedEl.innerHTML = ''
}

/** Called from the ▦ button on a card. The SVG may not be inlined yet on the first switch,
 *  so the id is parked and mountDiagram() replays it once the fetch lands. */
function locateInDiagram(cardId) {
  setView('diagram')
  if (!diagramNatural.w) {
    pendingDiagramLocate = cardId
    return
  }
  clearDiagramMarks()
  const hits = diagramElementsFor(cardId)
  for (const g of hits) g.classList.add('wd-hit')
  const full = node(cardId)
  const title = full ? titleOf(full) : cardId
  if (!hits.length) {
    diagramPickedEl.hidden = false
    diagramPickedEl.innerHTML = `<button type="button" class="close" data-picked-close aria-label="Close">×</button>
      <span class="kind">map card</span><h4>${esc(title)}</h4>
      <p class="empty">No element on the diagram cites #${esc(cardId)} yet.</p>`
    return
  }
  hits[0].scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' })
  diagramPickedEl.hidden = false
  diagramPickedEl.innerHTML = `<button type="button" class="close" data-picked-close aria-label="Close">×</button>
    <span class="kind">map card · ${hits.length} element${hits.length === 1 ? '' : 's'}</span>
    <h4>${esc(title)}</h4>
    <div class="cards">${hits
      .map((g) => {
        const isEdge = g.classList.contains('wd-edge')
        const id = g.getAttribute(isEdge ? 'data-edge' : 'data-node')
        return `<button type="button" data-diagram-el="${esc(id)}"><b>${isEdge ? '→' : '▪'}</b> ${esc(id)}</button>`
      })
      .join('')}</div>`
}

/** The overlay for a clicked element: the map cards that decided it, as links back. */
function showDiagramPicked(g) {
  const isEdge = g.classList.contains('wd-edge')
  const id = g.getAttribute(isEdge ? 'data-edge' : 'data-node')
  const label = isEdge
    ? id.replace('->', ' → ')
    : [...g.querySelectorAll('tspan[font-weight="700"]')].map((t) => t.textContent).join(' ') || id
  const ids = (g.getAttribute('data-cards') || '').split(',').filter(Boolean)
  const rows = ids.map((cid) => {
    const full = node(cid)
    return `<button type="button" data-go-card="${esc(cid)}"><b>#${esc(cid)}</b><br>${esc(full ? titleOf(full) : 'not in the map')}</button>`
  })
  diagramPickedEl.hidden = false
  diagramPickedEl.innerHTML = `<button type="button" class="close" data-picked-close aria-label="Close">×</button>
    <span class="kind">${isEdge ? 'connection' : 'component'}</span>
    <h4>${esc(label)}</h4>
    ${rows.length ? `<div class="cards">${rows.join('')}</div>` : `<p class="empty">No card id on this ${isEdge ? 'connection' : 'component'} yet.</p>`}`
}

diagramSvgInlineEl.addEventListener('click', (e) => {
  const g = e.target.closest('.wd-node,.wd-edge')
  if (!g) {
    clearDiagramMarks()
    hideDiagramPicked()
    return
  }
  clearDiagramMarks()
  g.classList.add('wd-sel')
  showDiagramPicked(g)
})

diagramPickedEl.addEventListener('click', (e) => {
  if (e.target.closest('[data-picked-close]')) {
    clearDiagramMarks()
    hideDiagramPicked()
    return
  }
  const back = e.target.closest('[data-go-card]')
  if (back) {
    go(back.dataset.goCard)
    return
  }
  // A row in the locate list: jump the pane to that element and select it.
  const jumpTo = e.target.closest('[data-diagram-el]')
  if (jumpTo) {
    const id = jumpTo.dataset.diagramEl
    const g =
      diagramSvgInlineEl.querySelector(`[data-node="${CSS.escape(id)}"]`) ??
      diagramSvgInlineEl.querySelector(`[data-edge="${CSS.escape(id)}"]`)
    if (g) g.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' })
  }
})

// One button, two things: the column-width overlay baked into the SVG, and the .wgrid
// source below it — both are "how was this drawn", so one toggle covers both instead of a
// separate checkbox that only a person already reading the source would think to flip.
let diagramDebugOn = false
let diagramSourceCache = ''
function applyDiagramDebug() {
  const g = diagramSvgInlineEl.querySelector('#debug-columns')
  if (g) g.style.display = diagramDebugOn ? 'block' : 'none'
  diagramSourceEl.hidden = !diagramDebugOn || !diagramSourceCache
  diagramSourceEl.textContent = diagramSourceCache
  diagramDebugBtn.classList.toggle('active', diagramDebugOn)
}
diagramDebugBtn.addEventListener('click', () => {
  diagramDebugOn = !diagramDebugOn
  applyDiagramDebug()
})

// The legend colours match the palette that the diagram renderer draws with.
const DIAGRAM_LEGEND = [
  ['var(--diagram-read)', 'browser reading from the server'],
  ['var(--diagram-state)', "reading today's state"],
  ['var(--diagram-agent)', 'running the agent'],
  ['var(--diagram-perm)', 'permission checks'],
  ['var(--diagram-write)', 'writing a decision'],
  ['var(--diagram-ext)', 'talking to an outside tool'],
  ['var(--diagram-dev)', 'the dev reload loop'],
]
const diagramLegendEl = el('diagram-legend')
function renderDiagramLegend() {
  diagramLegendEl.hidden = false
  diagramLegendEl.innerHTML = DIAGRAM_LEGEND.map(
    ([color, label]) => `<span class="lg-group"><span class="lg-dot" style="background:${color}"></span>${label}</span>`,
  ).join('')
}
renderDiagramLegend()

// #ui-board: the ticket board. A cited card opens on the map, the same as a link anywhere.
const boardView = el('board-view')
initBoard({
  root: el('board'),
  drawer: el('ticket-drawer'),
  md,
  knows,
  titleOf: (id) => titleOf(node(id)),
  openCard: go,
  // #ui-board-address: opening or closing a ticket is a move between addresses, so Back
  // closes it; an address that names a missing ticket falls back to the bare board.
  // The query holds the rest of what the board has open: the run, the step, the drawer sizes.
  onSelect: (/** @type {string | null} */ ticket, /** @type {string} */ search, /** @type {{ replace?: boolean }} */ opts) =>
    navigate(ticketPath(ticket) + search, opts),
  onMissing: () => history.replaceState(null, '', ticketPath(null)),
  // #ui-board-drawer: what the builds of one ticket gave the map, read from its
  // card obligations, which the board holds (#build-card-obligation); the cards that answer them
  // are on the map. Undefined while no build of the ticket has started.
  decisionsOf: (ticket) => {
    const os = ticket.obligations ?? []
    if (!os.length) return undefined
    const cards = [...new Set(os.flatMap((o) => G?.answers?.[o.id] ?? []))].map((id) => ({ id, proposed: !!node(id)?.proposed }))
    const followed = [...new Set(os.flatMap((o) => o.followed ?? []))]
    return { cards, followed }
  },
})

// #ui-flow: telemetry on the map. A card's id or title in it opens the card on the map (#ui-flow).
const flowView = el('flow-view')
// #chat-history: the chats in the Flow view. The panel draws with the renderer of the chat
// pane, into logs of its own that belong to no tab.
const chatHistory = createChatHistory({
  host: flowView,
  header: document.querySelector('header'),
  draw: {
    tab: (name, logEl) => ({ name, logEl, readOnly: true, bubbles: new Map(), toolGroup: null, turnEls: new Map(), openTurns: [] }),
    add: addChat,
    addAll,
    delta: applyDelta,
    settle: (tab, at) => {
      endAllTurns(tab)
      endOpenCalls(tab, at)
    },
  },
  isOpen: (name) => (name === ASSISTANT ? assistantOn : tabOrder.includes(name)),
  openCard: go,
})
initFlow({
  chats: chatHistory,
  root: el('flow'),
  graph: () => G,
  rollupBar,
  openCard: go,
  navigate,
  address: flowAddress,
})

// #ui-measure: the pipeline and tool measures. No card scope, so its address has no id.
const measureView = el('measure-view')
initMeasure({ root: el('measure'), graph: () => G, openCard: go })

/** Switches to a view at its own address. The map keeps the card it last had, and Flow its
 *  tab, scope and filters. */
function setView(v) {
  navigate(v === 'flow' ? flowAddress(flowRoute()) : pathFor(v, v === 'map' ? mapCard : WHAT))
}

let shownView = null

/** The address changed: show its view, and move the map card or the Flow scope to it. */
function applyRoute() {
  const { id, flow } = parseRoute()
  const v = routeView()
  if (v === 'map') localStorage.setItem(projectKey('werk-place'), location.pathname)
  // The first call runs before the tabs are restored. The tab's own position waits for them.
  if (v === 'map' && (shownView || startedOnCard)) mapCard = id
  if (v === 'map' && shownView) {
    const tab = tabs.get(activeName)
    if (tab) {
      tab.at = id
      saveTabsState()
    }
  }
  if (flow) setFlowRoute(flow)
  if (v !== shownView) showView(v)
  if (v === 'board') showTicket(parseRoute().ticket)
  if (G) render()
  else paintLoadingCard()
}

// ---------- #ui-card-page-loading ----------
/** A card page while the map is not read yet: the id and the title from the header index at
 *  once, and shimmering blocks in the places of the why, the body and the neighbours. With no
 *  title yet, the id stands and a block holds the title's place. Never a blank pane. */
function paintLoadingCard() {
  if (G || routeView() !== 'map') return
  const id = parseRoute().id
  if (id === HOME) return
  const title = headerIndex?.get(id)
  const blocks = (widths) => widths.map((w) => `<i class="sk" style="width:${w}%"></i>`).join('')
  el('crumbs').innerHTML =
    `<div class="crumbs-row"><button class="crumb" data-go="${HOME}">Home</button><span class="sep">›</span><span class="crumb now">#${esc(id)}</span></div>`
  el('alarms').innerHTML = ''
  el('hero').innerHTML = `<div class="hero loading" data-loading="${esc(id)}" aria-busy="true">
    <div class="tags"><span class="tag id">#${esc(id)}</span></div>
    ${title ? `<h1>${titleHTML(title)}</h1>` : `<h1 class="sk-title"><i class="sk" style="width:55%"></i></h1>`}
    <div class="sk-lines why">${blocks([92, 78])}</div>
    <div class="sk-lines body">${blocks([96, 88, 94, 60])}</div>
  </div>`
  el('sections').innerHTML =
    `<section class="sk-section" aria-hidden="true"><div class="sk-lines list">${blocks([70, 64, 76])}</div></section>`
  document.title = `${title ?? id} — werk`
}

function showView(v) {
  shownView = v
  localStorage.setItem(projectKey('werk-view'), v)
  for (const b of viewToggle.querySelectorAll('button')) b.classList.toggle('active', b.dataset.view === v)
  document.body.classList.toggle('view-graph', v === 'graph')
  document.body.classList.toggle('view-diagram', v === 'diagram')
  document.body.classList.toggle('view-board', v === 'board')
  document.body.classList.toggle('view-flow', v === 'flow')
  document.body.classList.toggle('view-measure', v === 'measure')
  mapView.hidden = v !== 'map'
  graphView.hidden = v !== 'graph'
  diagramView.hidden = v !== 'diagram'
  boardView.hidden = v !== 'board'
  flowView.hidden = v !== 'flow'
  measureView.hidden = v !== 'measure'
  if (v === 'graph') mountGraph(graphPick ?? (mapCard === HOME ? WHAT : mapCard))
  else unmountGraph()
  if (v === 'diagram') mountDiagram()
  if (v === 'board') mountBoard()
  else unmountBoard()
  if (v === 'flow') mountFlow()
  else unmountFlow()
  if (v === 'measure') mountMeasure()
  else unmountMeasure()
}

viewToggle.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-view]')
  if (b) setView(b.dataset.view)
})

applyRoute()

const typing = () => document.activeElement?.matches('input, textarea')

// #chat-tabs-strip: Cmd+1..5 select a tab by position — stable, since #chat-tabs-park never
// reshuffles the survivors, only closes the gap a park leaves. Works while typing: a
// modifier combo does not collide with the text itself.
document.addEventListener('keydown', (e) => {
  if (!(e.metaKey || e.ctrlKey)) return
  if (e.key >= '1' && e.key <= '9') {
    const target = stripOrder()[Number(e.key) - 1]
    if (target) {
      e.preventDefault()
      switchTo(target)
    }
    return
  }
  if (e.key === '[' || e.key === ']') {
    const order = stripOrder()
    if (order.length < 2) return
    e.preventDefault()
    const i = order.indexOf(activeName)
    const step = e.key === ']' ? 1 : -1
    const next = order[(i + step + order.length) % order.length]
    if (next) switchTo(next)
  }
})

document.addEventListener('keydown', (e) => {
  if (typing()) return
  if (e.key === '/') {
    e.preventDefault()
    jump.focus()
  }
  if (e.key === 'Backspace') {
    const p = routeView() === 'map' && parent(mapCard)
    if (p) go(p)
  }
})

// ---------- data ----------
async function load() {
  const data = await (await fetch('/api/graph')).json()
  G = {
    ...data,
    byId: new Map(data.nodes.map((n) => [n.id, n])),
    stale: new Set(data.stale),
    postponed: new Set(data.postponed),
    postponedOrigins: new Set(data.postponedOrigins ?? []),
    reopens: data.reopens ?? {},
    unchallenged: new Set(data.unchallenged),
    proposed: new Set(data.proposed ?? []),
    ghostEdges: data.ghostEdges ?? [],
    removed: data.removed ?? [],
  }
  render()
  refreshGraphTree()
  refreshGraphCanvas()
  refreshFlow()
  refreshMeasure()
  redrawDrawer()
}

// ---------- the context pie ----------
// Sonnet and Opus report their own window size in modelUsage, so the pie reflects whatever
// the running model actually has, not a guess baked into this file.

function renderContextFill({ used, max }) {
  const fill = max > 0 ? Math.min(1, used / max) : 0
  const color = fill >= 0.66 ? 'var(--stale)' : fill >= 0.33 ? 'var(--open)' : 'var(--proto)'
  contextPie.style.setProperty('--fill', fill)
  contextPie.style.setProperty('--pie-color', color)
  const pct = Math.round(fill * 100)
  contextPie.title = `${pct}% of the context window used`
  contextPopText.textContent = `${pct}% of the context window used — ${used.toLocaleString()} of ${max.toLocaleString()} tokens.`
}

contextPie.addEventListener('click', (e) => {
  e.stopPropagation()
  contextPop.hidden = !contextPop.hidden
})
document.addEventListener('click', (e) => {
  if (!contextPop.hidden && !e.target.closest('#context-fill')) contextPop.hidden = true
  if (!parkedMenu.hidden && !e.target.closest('#tab-parked-menu') && !e.target.closest('#tab-more')) parkedMenu.hidden = true
  if (!addMenu.hidden && !e.target.closest('#tab-add-menu') && !e.target.closest('#tab-add')) addMenu.hidden = true
})

contextClear.addEventListener('click', async () => {
  contextClear.disabled = true
  try {
    // #chat-tabs-clear: the conversation stays whole and is parked; an empty one takes its place.
    const res = await fetch('/api/convo/clear', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: activeName }),
    })
    const out = await res.json()
    if (!out.ok) throw new Error(out.error)
    contextPop.hidden = true
    // #chat-assistant-topics: a cleared assistant has no topic to show.
    if (out.name === ASSISTANT) topicFilter.close()
    replaceTab(out.old, out.name)
    await switchTo(out.name)
    refreshTitles()
  } catch (err) {
    alert(`werk could not clear the context: ${err.message}`)
  } finally {
    contextClear.disabled = false
  }
})

// A bad prompt can send the agent off for minutes with no way to cut it short. This kills
// the child now — its own route, since a park no longer kills (#chat-tabs-reap). The session
// is on disk, so the very next message to this tab resumes it, no restart needed.
interruptBtn.addEventListener('click', async () => {
  interruptBtn.disabled = true
  try {
    const res = await fetch('/api/convo/interrupt', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: activeName }),
    })
    const out = await res.json()
    if (!out.ok) throw new Error(out.error)
  } catch (err) {
    alert(`werk could not stop the turn: ${err.message}`)
  } finally {
    interruptBtn.disabled = false
  }
})

// ---------- the model selector ----------
// --model is a launch flag. Switching it restarts the child, which is why the selector
// disables itself while a turn is running, and the server refuses the switch if it isn't.

/** {model, advisor} <-> the one option value the <select> shows. */
const setModelSelect = ({ model, effort }) => {
  modelSelect.value = model === 'claude-sonnet-5-6[1m]' ? 'sonnet+advisor' : model
  // A setting with no effort shows the model's start value, never the previous tab's.
  effortSelect.value = effort ?? startEffort(modelSelect.value)
}
const settingFor = (option) =>
  option === 'sonnet+advisor' ? { model: 'claude-sonnet-5-6[1m]', advisor: 'claude-opus-5-6' } : { model: option, advisor: null }

// A model change sends no effort, so the server applies that model's default. An effort
// change keeps the model that is showing.
const switchModel = async (body) => {
  modelSelect.disabled = true
  effortSelect.disabled = true
  try {
    const res = await fetch('/api/model', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...body, convo: activeName }),
    })
    const out = await res.json()
    if (!out.ok) throw new Error(out.error)
  } catch (err) {
    alert(`werk could not switch models: ${err.message}`)
    hydrateTab(activeName)
  } finally {
    const busy = chatState.classList.contains('busy')
    modelSelect.disabled = busy
    effortSelect.disabled = busy
  }
}
// The start effort of each model, as in #chat-effort. The server applies the same values.
const startEffort = (option) => (option === 'sonnet+advisor' ? 'high' : 'medium')
modelSelect.addEventListener('change', () => {
  effortSelect.value = startEffort(modelSelect.value)
  switchModel(settingFor(modelSelect.value))
})
effortSelect.addEventListener('change', () => switchModel({ ...settingFor(modelSelect.value), effort: effortSelect.value }))

// #chat-tabs-follow: navigating the map inside a tab updates only that tab's position.
// Switching away and back restores it — see switchTo, which sets the address the other way.
addEventListener('popstate', () => applyRoute())

// ---------- #ui-unreachable ----------
// While the live channel is down every view keeps its content. A banner across the top counts
// down to the next try, and every control that writes is disabled. The browser's own retry is
// off (the channel is closed on an error) so the countdown is the page's retry: one try each
// RETRY_S seconds, or at once with Retry now. A connect reads the whole map, so the banner
// goes with the first read.
const RETRY_S = 3
const WRITE_CONTROLS = [
  '[data-accept-change]',
  '[data-remove]',
  '[data-restore]',
  '[data-build-subtree]',
  '[data-resume-subtree]',
  '[data-restart-subtree]',
  '[data-stop-build]',
  '[data-trigger]',
  '[data-archive]',
  '[data-answer]',
  '.next-btn',
  '.rd-all',
  '.rd-up',
  '#interrupt-btn',
  '#context-clear',
  '#model-select',
  '#effort-select',
  '#tab-add',
].join(',')
const unreachableBar = el('unreachable')
let unreachable = false
let retryIn = 0
let retryTimer = null

/** Disables each write control now on the page, and remembers which ones it disabled. */
function lockWrites() {
  for (const c of document.querySelectorAll(WRITE_CONTROLS)) {
    if (c.disabled) continue
    c.disabled = true
    c.dataset.lockedByUnreachable = ''
  }
  el('chat-composer').classList.add('writes-off')
}
function unlockWrites() {
  for (const c of document.querySelectorAll('[data-locked-by-unreachable]')) {
    c.disabled = false
    delete c.dataset.lockedByUnreachable
  }
  el('chat-composer').classList.remove('writes-off')
  // The model controls follow the running turn again, not only the connection.
  const running = turnRunning(tabs.get(activeName)?.status ?? {})
  modelSelect.disabled = running
  effortSelect.disabled = running
}
// A view redraws its controls from a template, so a control that arrives while the channel is
// down is disabled as it arrives.
// Code that enables a control by its own rule is caught the same way.
new MutationObserver(() => {
  if (unreachable) lockWrites()
}).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] })

function paintUnreachable() {
  unreachableBar.querySelector('.ur-text').textContent =
    retryIn > 0 ? `werk is not reachable. Reconnecting in ${retryIn} s` : 'werk is not reachable. Reconnecting…'
}

function setUnreachable(on) {
  if (on === unreachable) return
  unreachable = on
  unreachableBar.hidden = !on
  document.body.classList.toggle('is-unreachable', on)
  if (on) lockWrites()
  else unlockWrites()
}

function startCountdown() {
  clearInterval(retryTimer)
  retryIn = RETRY_S
  paintUnreachable()
  retryTimer = setInterval(() => {
    retryIn -= 1
    if (retryIn > 0) return paintUnreachable()
    retryNow()
  }, 1000)
}

function retryNow() {
  clearInterval(retryTimer)
  retryIn = 0
  paintUnreachable()
  stream.connect()
}

unreachableBar.querySelector('.ur-retry').addEventListener('click', retryNow)

/** The live channel: a thin layer over EventSource that keeps every listener, so a new
 *  connection carries them again after a retry. */
function liveStream(url) {
  const kept = []
  let source = null
  const self = {
    onopen: null,
    onerror: null,
    addEventListener(type, fn) {
      kept.push([type, fn])
      source?.addEventListener(type, fn)
    },
    connect() {
      source?.close()
      source = new EventSource(url)
      for (const [type, fn] of kept) source.addEventListener(type, fn)
      const mine = source
      source.onopen = (e) => mine === source && self.onopen?.(e)
      source.onerror = (e) => mine === source && self.onerror?.(e)
    },
  }
  self.connect()
  return self
}

const stream = liveStream('/api/live')
// #map-views-read: a write before this connect sent no push to this page — the server
// was down, or the page was not connected yet. So every connect, the first included and every
// reconnect after a restart, fetches the whole map. No timer polls the log.
stream.onopen = () => {
  clearInterval(retryTimer)
  el('live').classList.add('on')
  // #chat-history: the channel replays nothing, so the chats are read again.
  chatHistory.refresh()
  // #proj-serve-trust: a read starts no agent. This change carries the token, so the server
  // may start what waits in the project this person has open.
  fetch('/api/open', { method: 'POST' }).catch(() => {})
  // The banner stays until the whole map is read: the controls work on a map that is current.
  load().then(
    () => setUnreachable(false),
    () => stream.onerror(),
  )
}
stream.onerror = () => {
  el('live').classList.remove('on')
  setUnreachable(true)
  startCountdown()
}
stream.addEventListener('changed', load)
stream.addEventListener('measure', refreshMeasure)
// #ui-switcher: a project was added or removed, or a turn started or ended in one.
stream.addEventListener('projects', refreshProjects)
// #ui-diagram-sync: the server keeps the diagram in step with the decided cards. The view
// shows that a run is going or that the last one failed, and reloads a new drawing. After an
// update it says whether the redraw was a local edit or a restructure (#ui-diagram-redraw).
const diagramSyncEl = el('diagram-sync')
function showDiagramSync(s) {
  if (!s) return
  const kind = s.state === 'idle' && s.last?.result === 'updated' ? s.last.kind : undefined
  diagramSyncEl.hidden = s.state === 'idle' && !kind
  diagramSyncEl.classList.toggle('failed', s.state === 'failed')
  diagramSyncEl.classList.toggle('restructure', kind === 'restructure')
  diagramSyncEl.textContent =
    s.state === 'running'
      ? 'updating…'
      : s.state === 'failed'
        ? 'diagram update failed — showing the last good one'
        : kind === 'restructure'
          ? `last redraw: restructure — ${s.last.reason}`
          : 'last redraw: local edit'
  diagramSyncEl.title = s.state === 'failed' ? (s.last?.detail ?? '') : kind ? (s.last.reason ?? '') : ''
  if (s.state === 'idle' && s.last?.result === 'updated' && svgLoaded) {
    svgLoaded = false
    if (!el('diagram-view').hidden) mountDiagram()
  }
}
stream.addEventListener('diagram', (e) => showDiagramSync(JSON.parse(e.data)))
fetch('/api/diagram-sync')
  .then((r) => r.json())
  .then(showDiagramSync, () => {})
// #ui-board: board.jsonl or a ticket file changed, and new lines from a live build session.
stream.addEventListener('board', refreshBoard)
stream.addEventListener('ticket-log', (e) => onTicketLog(JSON.parse(e.data)))
stream.addEventListener('plan-log', (e) => onPlanLog(JSON.parse(e.data)))
// #ui-board-plan, #ui-board-plan-marker: a subtree whose plan or run still works carries a
// marker on the map.
async function refreshLivePlans() {
  let next
  try {
    next = new Set(((await (await fetch('/api/board')).json()).plans ?? []).filter((p) => p.marker).map((p) => p.run))
  } catch {
    return
  }
  if ([...next].join() === [...livePlans].join()) return
  livePlans = next
  if (G && routeView() === 'map') render()
}
stream.addEventListener('board', refreshLivePlans)
refreshLivePlans()
// #map-review-live: the stale cards a live reviewer is reading.
async function refreshLiveReviews() {
  let next
  try {
    next = new Set((await (await fetch('/api/mark-review')).json()).cards ?? [])
  } catch {
    return
  }
  if ([...next].join() === [...liveReviews].join()) return
  liveReviews = next
  if (G && routeView() === 'map') render()
}
stream.addEventListener('mark-review', refreshLiveReviews)
stream.addEventListener('changed', refreshLiveReviews)
refreshLiveReviews()
// A file under web/ changed. The page is running the old code, so reload it. The open card
// is in the hash, each tab's position and the strip are in localStorage, and the
// transcripts are on the server. Only the drafts and half-filled question forms live in
// the page — every tab's, not only the active one's — so they are stashed first. A reload
// that eats a half-typed message is worse than no reload. #chat-tabs-reload.
function stashDrafts() {
  const tab = tabs.get(activeName)
  if (tab) tab.draft = chatInput.value
  const drafts = {}
  for (const [name, t] of tabs) if (t.draft) drafts[name] = t.draft
  sessionStorage.setItem(projectKey('werk-drafts'), JSON.stringify(drafts))
}
// #how-dev-loop: the browser signals every page that goes away, so a
// forced reload, a manual reload and a closing tab all stash the draft. Not per keystroke.
addEventListener('pagehide', stashDrafts)
stream.addEventListener('reload', () => {
  stashDrafts()
  sessionStorage.setItem(projectKey('werk-answers'), JSON.stringify(askList.stash()))
  location.reload()
})

// Every stream event carries `convo`. main's own events arrive tagged the same as any
// fork's — see manager.onSpawn in server.ts — so there is no special case for `main` here.
stream.addEventListener('chat', (e) => {
  const m = JSON.parse(e.data)
  addChat(ensureTab(m.convo || 'main'), m)
  if (m.convo === ASSISTANT) topicFilter.onMessage(m)
})
stream.addEventListener('delta', (e) => {
  const d = JSON.parse(e.data)
  applyDelta(ensureTab(d.convo || 'main'), d)
  if (d.convo === ASSISTANT) topicFilter.onDelta(d)
})
stream.addEventListener('status', (e) => {
  const s = JSON.parse(e.data)
  const tab = ensureTab(s.convo || 'main')
  const running = turnRunning(s)
  if (running && !tab.wasRunning) tab.startedAt = Date.now()
  // A turn that adds a card mentions it in the same message, and that bubble rendered
  // before the card existed. Repaint the map, and this tab's own transcript, once the turn
  // is over, so the reference becomes a link. Doing it mid-turn would fight the deltas.
  if (tab.wasRunning && !running) {
    load()
    hydrateTab(tab.name)
  }
  tab.wasRunning = running
  tab.status = s
  tab.dead = s.state === 'dead'
  // #chat-pane-running: a call ends when the agent turns to thinking, writing or stops. It does
  // not end while a question waits: the call has not run yet.
  if (['thinking', 'writing', 'idle', 'dead'].includes(s.state)) endOpenCalls(tab, Date.now())
  if (tab.name === activeName) paintStatusUI(s)
  if (s.state === 'dead' && tab.name !== activeName) noteDead(tab.name)
  settleTabs()
})
stream.addEventListener('asks', (e) => askList.apply(JSON.parse(e.data)))
stream.addEventListener('model', (e) => {
  const d = JSON.parse(e.data)
  const tab = ensureTab(d.convo || 'main')
  tab.model = d
  if (tab.name === activeName) setModelSelect(d)
})
// #chat-model: a clear in any page empties every page's transcript.
stream.addEventListener('cleared', (e) => {
  const d = JSON.parse(e.data)
  if (tabs.has(d.convo || 'main')) hydrateTab(d.convo || 'main')
})
// #chat-title: a title came or changed in some page, so every page reads the titles again.
stream.addEventListener('title', () => {
  refreshTitles().then(renderTabStrip)
})
// #chat-history: the Flow view's list and panel follow the same events. They only read.
stream.addEventListener('chat', (e) => chatHistory.onChat(JSON.parse(e.data)))
stream.addEventListener('delta', (e) => chatHistory.onDelta(JSON.parse(e.data)))
stream.addEventListener('status', (e) => chatHistory.onStatus(JSON.parse(e.data)))
stream.addEventListener('background', (e) => chatHistory.onBackground(JSON.parse(e.data)))
stream.addEventListener('asks', (e) => chatHistory.onAsks(JSON.parse(e.data)))
stream.addEventListener('cleared', (e) => chatHistory.onCleared(JSON.parse(e.data).convo || 'main'))
stream.addEventListener('title', () => chatHistory.readList())
stream.addEventListener('subagents', () => chatHistory.onSubagents())
stream.addEventListener('context', (e) => {
  const d = JSON.parse(e.data)
  const tab = ensureTab(d.convo || 'main')
  tab.context = d
  if (tab.name === activeName) renderContextFill(d)
})
// #chat-background-agents: its own event because it can change with the turn otherwise idle —
// nothing else here would repaint the pinned line or the tab dot for that case.
stream.addEventListener('background', (e) => {
  const d = JSON.parse(e.data)
  const tab = ensureTab(d.convo || 'main')
  tab.background = d.tasks ?? []
  if (tab.name === activeName) paintStatusUI(tab.status)
  settleTabs()
})

/** Every conversation this browser had open, live or parked, reappears — #chat-tabs-park:
 *  nothing is ever closed. New from the server's own list are folded in too, so a fork
 *  made from another browser tab is not invisible here. */
async function hydrateInitialTabs() {
  const saved = loadTabsState()
  tabOrder = saved.order.filter((n, i) => n !== ASSISTANT && saved.order.indexOf(n) === i)
  parkedOrder = (saved.parked ?? []).filter((n) => n !== ASSISTANT && !tabOrder.includes(n))
  activeName = tabOrder.includes(saved.active) || saved.active === ASSISTANT ? saved.active : (tabOrder[0] ?? ASSISTANT)
  ensureTab(activeName)
  for (const name of [...tabOrder, ...parkedOrder]) ensureTab(name).at = saved.at?.[name] ?? null

  try {
    const { convos } = await (await fetch('/api/convos')).json()
    for (const c of convos) {
      const tab = ensureTab(c.name, c.home)
      // The card of its last turn, for a tab this browser has no saved position for.
      tab.at ??= c.at ?? null
      tab.dead = c.dead
      // #chat-tabs-signal: a background death found on load surfaces like one seen live, not
      // only as a red dot.
      if (c.dead && c.name !== activeName) noteDead(c.name)
      tab.background = c.background ?? []
      tab.title = c.title ?? ''
      // #chat-assistant-tab: the assistant is pinned, never on the strip's order or parked.
      if (c.kind === 'assistant') {
        assistantOn = true
        continue
      }
      if (!tabOrder.includes(c.name) && !parkedOrder.includes(c.name)) parkedOrder.push(c.name)
    }
  } catch {}
  // An empty strip is valid only beside the assistant's chip.
  if (!assistantOn && !tabOrder.length) {
    tabOrder = ['main']
    parkedOrder = parkedOrder.filter((n) => n !== 'main')
    activeName = 'main'
    ensureTab('main')
  }
  // A tab this browser never touched sorts as oldest, not as "just now".
  for (const [name, tab] of tabs) tab.lastTouch = saved.touched?.[name] ?? 0

  // The map card is the active tab's position — #chat-tabs-follow keeps them in step. A load
  // with no card in its address moves the map to wherever the active tab was instead.
  const active = tabs.get(activeName)
  if (startedOnCard) active.at = mapCard
  else if (active.at) {
    if (routeView() === 'map') navigate(pathFor('map', active.at), { replace: true })
    else {
      mapCard = active.at
      if (G) render()
    }
  }

  for (const [name, tab] of tabs) tab.logEl.hidden = name !== activeName
  // A draft stashed by a reload. Unless something was typed while this loaded.
  if (!chatInput.value) chatInput.value = active.draft
  await Promise.all([...stripOrder()].map((name) => hydrateTab(name)))
  for (const [name, tab] of tabs) tab.logEl.hidden = name !== activeName
  // The view of one topic that was open before a reload of the page takes its place again.
  topicFilter.paint()
  tabsReady = true
  renderTabStrip()
  saveTabsState()
}

// The graph first. cardLinks() asks the graph whether an id is a card, so a transcript
// rendered before the graph arrives has no links in it.
load().then(hydrateInitialTabs)
loadAsks()
loadCommands()
