/**
 * #chat-history: the chats in the Flow view. A table of every conversation, and a read-only
 * panel with the log of one, live while that chat runs. Nothing here sends a message or
 * changes a chat: it reads /api/chats and /api/chats/log, and it follows the events that the
 * page already gets.
 *
 * The table and the panel live in elements of their own. Flow draws its content again on each
 * change of the map, and only moves the table back into place, so the search field, the panel
 * and its scroll position stay.
 */
import { shownTasks } from './assistant-view.js'
import { ago, arrange, inScope, isActive, matches, shownCount, STATES, stateOf, withLine } from './chat-history-state.js'
import { HOME } from './md.js'

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const keyOf = (m) => `${m.id ?? ''}|${m.at}|${m.from}|${m.text}`
const cardName = (id) => (id === HOME ? 'Home' : `#${id}`)
const counted = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

/**
 * `host` is the element of the Flow view, and `header` the page header that the panel starts
 * under. `draw` is the renderer of the chat pane: it makes a log to draw into, adds a finished
 * line or a streamed part, and ends what still counts in a log that no longer runs. `isOpen`
 * says whether a chat's tab is on this browser's strip.
 */
export function createChatHistory({ host, header, draw, isOpen, openCard }) {
  const section = document.createElement('section')
  section.className = 'flow-section ch'
  section.innerHTML = `<h3>Chats</h3>
    <div class="flow-filters"><span class="ch-pills"></span><input class="ch-search" type="search" placeholder="search by title or card" aria-label="Search chats"></div>
    <div class="ch-list"></div>`

  const panel = document.createElement('aside')
  panel.className = 'ch-panel'
  panel.hidden = true
  panel.tabIndex = -1
  panel.setAttribute('aria-label', 'Log of one chat, read only')
  panel.innerHTML = `<header class="ch-head">
      <div class="ch-head-row"><h4 class="ch-title"></h4><span class="ch-ro">read only</span><button type="button" class="ch-close" title="Close (Esc)" aria-label="Close">✕</button></div>
      <div class="ch-meta"></div>
    </header>
    <button type="button" class="ch-earlier" hidden>Show earlier lines</button>
    <div class="ch-logs"></div>
    <footer class="ch-note"></footer>`
  host.append(panel)
  const part = (sel) => panel.querySelector(sel)
  const logs = part('.ch-logs')

  let mounted = false
  /** name -> the row the server gave, kept current by the events. */
  const rows = new Map()
  /** name -> the question that is open for it. */
  let asked = new Map()
  let loaded = false
  let problem = ''
  let scope = null
  let state = 'all'
  let all = false
  let order = null
  let reading = 0
  /** Events that arrived while the list was being read. */
  let late = null
  let timer = null

  let open = null // { name, messages, start, more, lines, turns, loading, tab, log, buffer, error }
  let opened = 0

  // ---------- the list ----------

  const rowState = (row) => stateOf(row, { open: isOpen(row.name), asked: asked.has(row.name) })
  const view = () => [...rows.values()].map((row) => ({ ...row, state: rowState(row) }))

  async function readList() {
    if (!mounted) return
    const mine = ++reading
    late ??= []
    const res = await fetch('/api/chats').catch(() => null)
    const data = res ? await res.json().catch(() => null) : null
    if (mine !== reading) return
    const missed = late
    late = null
    loaded = true
    if (!res?.ok || !data) {
      problem = data?.error ?? 'werk could not read the chats.'
    } else {
      problem = ''
      rows.clear()
      for (const row of data.chats) rows.set(row.name, row)
      asked = new Map(data.chats.filter((c) => c.asking).map((c) => [c.name, c.asking]))
      for (const apply of missed) apply()
    }
    paint()
  }

  function pill(id, count) {
    return `<button type="button" data-ch-state="${id}" class="${state === id ? 'on' : ''}" aria-pressed="${state === id}">${id === 'all' ? '' : `<i class="ch-dot ${id}"></i>`}${id} <small>${count}</small></button>`
  }

  function rowHTML(row) {
    const preview = row.state === 'waiting' ? (asked.get(row.name) ?? row.preview) : row.state === 'running' ? row.preview : ''
    return `<tr data-ch-row="${esc(row.name)}" class="${open?.name === row.name ? 'sel' : ''}" tabindex="0">
      <td class="ch-state"><span class="ch-st ${row.state}"><i class="ch-dot ${row.state}"></i>${row.state}</span></td>
      <td class="ch-chat"><div class="ch-name${row.title ? '' : ' none'}" title="${esc(row.title)}">${esc(row.title || `no title yet (${row.name})`)}</div>${preview ? `<div class="ch-preview" title="${esc(preview)}">${esc(preview)}</div>` : ''}</td>
      <td class="ch-home">${row.home ? esc(cardName(row.home)) : 'none'}</td>
      <td class="num ch-turns">${row.turns}</td>
      <td class="num ch-last">${ago(row.lastAt)}</td>
    </tr>`
  }

  function paintList() {
    const scoped = view().filter((r) => inScope(r, scope))
    order = arrange(order, scoped)
    const count = (s) => scoped.filter((r) => r.state === s).length
    // A pill for dead chats shows only when there is one.
    section.querySelector('.ch-pills').innerHTML =
      pill('all', scoped.length) +
      STATES.filter((s) => s !== 'dead' || count(s) || state === s)
        .map((s) => pill(s, count(s)))
        .join('')
    const byName = new Map(scoped.map((r) => [r.name, r]))
    const query = section.querySelector('.ch-search').value
    const found = order.map((n) => byName.get(n)).filter((r) => (state === 'all' || r.state === state) && matches(r, query))
    const limit = all ? found.length : shownCount(found)
    const list = section.querySelector('.ch-list')
    const focused = list.contains(document.activeElement) ? document.activeElement.dataset.chRow : null
    const note = problem || (!loaded ? 'Reading the chats…' : !found.length ? 'No chats match.' : '')
    list.innerHTML = found.length
      ? `<table class="flow-table ch-table"><thead><tr><th class="ch-state">state</th><th>chat</th><th class="ch-home">home card</th><th class="num ch-turns">turns</th><th class="num ch-last">last activity</th></tr></thead>
        <tbody>${found.slice(0, limit).map(rowHTML).join('')}</tbody></table>
        ${found.length > shownCount(found) ? `<button type="button" class="ch-all" data-ch-all>${all ? 'show fewer' : `show all ${found.length}`}</button>` : ''}${problem ? `<p class="flow-note">${esc(problem)}</p>` : ''}`
      : `<p class="flow-note">${esc(note)}</p>`
    if (focused) list.querySelector(`[data-ch-row="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true })
  }

  // ---------- the panel ----------

  const openRow = () => open && rows.get(open.name)
  const openState = () => {
    const row = openRow()
    return row ? rowState(row) : 'parked'
  }

  function paintHead() {
    if (!open) return
    const row = openRow()
    const now = openState()
    const home = row?.home
    part('.ch-title').textContent = row?.title || `no title yet (${open.name})`
    part('.ch-title').title = open.name
    part('.ch-meta').innerHTML = `<span class="ch-st ${now}"><i class="ch-dot ${now}"></i>${now}</span>
      ${home ? `<button type="button" class="ch-card" data-ch-card="${esc(home)}">${esc(cardName(home))}</button>` : '<span>no home card</span>'}
      <span>${counted(row?.turns ?? open.turns, 'turn')}</span><span>${counted(row?.lines ?? open.lines, 'line')}</span><span>last line ${ago(row?.lastAt)}</span>`
    part('.ch-note').textContent =
      open.error ||
      (open.loading
        ? 'Reading the log…'
        : now === 'running'
          ? 'Live. New lines appear here as the agent writes.'
          : now === 'waiting'
            ? "The agent waits for an answer. Answer it in the chat's own tab."
            : 'Read only. New lines appear here if the chat runs again.')
    part('.ch-earlier').hidden = !open.more
  }

  const atEnd = () => open.log.scrollHeight - open.log.scrollTop - open.log.clientHeight < 80
  // A button of a next action would send its message to the tab in use, which can be another
  // chat. A jump to a fork's parent would switch that tab. The reader has neither.
  const strip = () => {
    for (const b of open.log.querySelectorAll('.next-btns, .fork-jump')) b.remove()
  }
  const settle = () => draw.settle(open.tab, Date.parse(open.messages.at(-1)?.at) || Date.now())

  /** Draws every line the panel holds into a new log. */
  function redraw() {
    const log = document.createElement('div')
    log.className = 'chat-log ch-log'
    logs.replaceChildren(log)
    open.log = log
    open.tab = draw.tab(open.name, log)
    for (const m of open.messages) draw.add(open.tab, m)
    strip()
    if (!isActive(openState())) settle()
    log.scrollTop = log.scrollHeight
  }

  async function readLog() {
    const mine = ++opened
    const name = open.name
    open.loading = true
    open.buffer = []
    paintHead()
    const res = await fetch(`/api/chats/log?convo=${encodeURIComponent(name)}`).catch(() => null)
    const data = res ? await res.json().catch(() => null) : null
    if (mine !== opened || !open) return
    open.loading = false
    if (!res?.ok || !data) {
      open.error = data?.error ?? 'werk could not read this log.'
      logs.replaceChildren()
      return paintHead()
    }
    const seen = new Set(data.messages.map(keyOf))
    open.error = ''
    open.messages = [...data.messages, ...open.buffer.filter((m) => !seen.has(keyOf(m)))]
    Object.assign(open, { start: data.start, more: data.more, lines: data.lines, turns: data.turns, buffer: [] })
    redraw()
    paintHead()
  }

  async function readEarlier() {
    const mine = opened
    const res = await fetch(`/api/chats/log?convo=${encodeURIComponent(open.name)}&before=${open.start}`).catch(() => null)
    if (!res?.ok || mine !== opened || !open) return
    const data = await res.json()
    const below = open.log.scrollHeight - open.log.scrollTop
    open.messages = [...data.messages, ...open.messages]
    open.start = data.start
    open.more = data.more
    redraw()
    open.log.scrollTop = open.log.scrollHeight - below
    paintHead()
  }

  function layout() {
    const shown = Boolean(open)
    panel.hidden = !shown
    document.body.classList.toggle('ch-reading', shown && mounted)
    if (shown) panel.style.top = `${header.offsetHeight}px`
  }

  function show(name) {
    open = { name, messages: [], start: 0, more: false, lines: 0, turns: 0, buffer: [], error: '' }
    logs.replaceChildren()
    layout()
    panel.focus({ preventScroll: true })
    paintList()
    return readLog()
  }

  function close() {
    if (!open) return
    const name = open.name
    open = null
    opened++
    logs.replaceChildren()
    layout()
    paintList()
    section.querySelector(`[data-ch-row="${CSS.escape(name)}"]`)?.focus({ preventScroll: true })
  }

  function paint() {
    if (!mounted) return
    paintList()
    paintHead()
  }

  /** Many events arrive while agents write. One repaint serves a short run of them. */
  function paintSoon() {
    if (timer) return
    timer = setTimeout(() => {
      timer = null
      paint()
    }, 150)
  }

  // ---------- the events of the page's live channel ----------

  /** Changes a row now, and again after a read of the list that is on its way. */
  function change(name, fn) {
    if (!mounted) return
    const apply = () => {
      const row = rows.get(name)
      if (row) rows.set(name, fn(row))
    }
    late?.push(apply)
    if (loaded && !rows.has(name)) return void (late ?? readList())
    apply()
    paintSoon()
  }

  /** The panel's chat went from running to not running. */
  function followState(name, before) {
    if (open?.name !== name || open.loading || !open.tab) return
    if (isActive(before) && !isActive(openState())) settle()
  }

  function onChat(m) {
    const name = m.convo || 'main'
    change(name, (row) => withLine(row, m))
    if (!mounted || open?.name !== name) return
    if (open.loading) return void open.buffer.push(m)
    if (!open.tab) return
    const follow = atEnd()
    open.messages.push(m)
    draw.add(open.tab, m)
    strip()
    if (follow) open.log.scrollTop = open.log.scrollHeight
  }

  function onDelta(d) {
    // While the log is read, a part is dropped: the finished block brings it whole.
    if (!mounted || open?.name !== (d.convo || 'main') || open.loading || !open.tab) return
    draw.delta(open.tab, d)
  }

  function onStatus(s) {
    const name = s.convo || 'main'
    const before = open?.name === name ? openState() : null
    change(name, (row) => ({ ...row, status: s.state, dead: s.state === 'dead' }))
    followState(name, before)
  }

  function onBackground(d) {
    const name = d.convo || 'main'
    const before = open?.name === name ? openState() : null
    change(name, (row) => ({ ...row, background: (row.kind === 'assistant' ? shownTasks(d.tasks ?? []) : (d.tasks ?? [])).length }))
    followState(name, before)
  }

  function onAsks(list) {
    if (!mounted) return
    const next = new Map(list.map((a) => [a.convo, String(a.label ?? '').split('\n')[0]]))
    late?.push(() => {
      asked = next
    })
    asked = next
    paintSoon()
  }

  // ---------- the person's input ----------

  section.addEventListener('click', (e) => {
    const pillButton = e.target.closest('[data-ch-state]')
    const row = e.target.closest('[data-ch-row]')
    if (pillButton) state = pillButton.dataset.chState
    else if (e.target.closest('[data-ch-all]')) all = !all
    else if (row) return void show(row.dataset.chRow)
    else return
    // A new filter sorts the rows again.
    order = null
    paintList()
  })
  section.addEventListener('keydown', (e) => {
    const row = e.target.closest('[data-ch-row]')
    if (!row || (e.key !== 'Enter' && e.key !== ' ')) return
    e.preventDefault()
    show(row.dataset.chRow)
  })
  section.querySelector('.ch-search').addEventListener('input', () => {
    order = null
    paintList()
  })
  // Only while the focus is here. Escape elsewhere answers a question of the chat pane.
  for (const el of [section, panel]) {
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || !open) return
      e.preventDefault()
      e.stopPropagation()
      close()
    })
  }
  panel.addEventListener('click', (e) => {
    const card = e.target.closest('[data-ch-card]')
    if (e.target.closest('.ch-close')) close()
    else if (e.target.closest('.ch-earlier')) readEarlier()
    else if (card) openCard(card.dataset.chCard)
  })
  // "now" and "2m ago" grow old with no event.
  setInterval(paint, 30_000)
  // The header wraps in a narrow window, and the panel starts under it.
  new ResizeObserver(layout).observe(header)

  return {
    /** The table, for Flow to put in its place. */
    el: section,
    /** The ids of the Flow scope, or null for the whole map. */
    setScope(ids) {
      const same = ids === scope || (ids && scope && ids.size === scope.size && [...ids].every((i) => scope.has(i)))
      if (!same) order = null
      scope = ids
      if (mounted) paintList()
    },
    mount() {
      mounted = true
      order = null
      layout()
      paintList()
      readList()
      if (open) readLog()
    },
    unmount() {
      mounted = false
      document.body.classList.remove('ch-reading')
    },
    /** Events can be lost while the page is not connected, so it reads again. */
    refresh() {
      if (!mounted) return
      readList()
      if (open) readLog()
    },
    /** A chat was cleared: its log is a new one. */
    onCleared(name) {
      if (!mounted) return
      readList()
      if (open?.name === name) readLog()
    },
    readList,
    paint,
    onChat,
    onDelta,
    onStatus,
    onBackground,
    onAsks,
  }
}
