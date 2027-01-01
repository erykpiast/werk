/**
 * #chat-history: the chats in the Flow view. A table of every conversation, and a read-only
 * panel with the log of one, live while that chat runs. Nothing here sends a message or
 * changes a chat: it reads /api/chats and /api/chats/log, and it follows the events that the
 * page already gets.
 *
 * #chat-subagent-logs: a subagent of the assistant is a row too, marked as one. The server
 * says whether it runs, and signals each run of new lines.
 *
 * The table and the panel live in elements of their own. Flow draws its content again on each
 * change of the map, and only moves the table back into place, so the search field, the panel
 * and its scroll position stay.
 */
import { shownTasks } from './assistant-view.js'
import { ago, arrange, inScope, isActive, matches, shownCount, STATES, stateOf, withLine } from './chat-history-state.js'
import { HOME } from './md.js'
import { topicChip } from './topics.js'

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
  /** The log that the address names, to open once the list is read. */
  let wanted = ''
  /** Hears each choice of the person that the address keeps (#ui-flow-tabs-address). */
  let told = /** @type {(view: object, replace?: boolean) => void} */ (() => {})
  let reading = 0
  /** Events that arrived while the list was being read. */
  let late = null
  let timer = null
  /** A read of the whole list that waits for a short run of events to end. */
  let again = /** @type {ReturnType<typeof setTimeout> | null} */ (null)

  let open = /** @type {any} */ (null) // { name, messages, start, more, lines, turns, next, loading, tab, log, buffer, error }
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
    followRun()
    if (wanted && mounted) show(wanted)
  }

  /** Only the server knows which subagents there are and which run. */
  function readSoon() {
    if (!mounted || again) return
    again = setTimeout(() => {
      again = null
      readList()
    }, 300)
  }

  function pill(id, count) {
    return `<button type="button" data-ch-state="${id}" class="${state === id ? 'on' : ''}" aria-pressed="${state === id}">${id === 'all' ? '' : `<i class="ch-dot ${id}"></i>`}${id} <small>${count}</small></button>`
  }

  const markOf = (/** @type {any} */ sub) =>
    sub
      ? `<span class="ch-marks"><span class="ch-sub">${sub.parent ? 'nested subagent' : 'subagent'}</span>${topicChip(sub.topic)}</span>`
      : ''
  const titleOf = (/** @type {any} */ row, /** @type {string} */ name) => row?.title || `no title yet (${name})`

  function rowHTML(row) {
    const preview = row.state === 'waiting' ? (asked.get(row.name) ?? row.preview) : row.state === 'running' ? row.preview : ''
    return `<tr data-ch-row="${esc(row.name)}" class="${open?.name === row.name ? 'sel' : ''}" tabindex="0">
      <td class="ch-state"><span class="ch-st ${row.state}"><i class="ch-dot ${row.state}"></i>${row.state}</span></td>
      <td class="ch-chat"><div class="ch-name${row.title ? '' : ' none'}" title="${esc(row.title)}">${markOf(row.sub)}${esc(titleOf(row, row.name))}</div>${preview ? `<div class="ch-preview" title="${esc(preview)}">${esc(preview)}</div>` : ''}</td>
      <td class="ch-home">${row.home ? esc(cardName(row.home)) : 'none'}</td>
      <td class="num ch-turns">${row.sub ? '—' : row.turns}</td>
      <td class="num ch-last">${ago(row.lastAt)}</td>
    </tr>`
  }

  function paintList() {
    const scoped = view().filter((r) => inScope(r, scope))
    order = arrange(order, scoped)
    const count = (s) => scoped.filter((r) => r.state === s).length
    // A pill for dead chats or finished subagents shows only when there is one.
    section.querySelector('.ch-pills').innerHTML =
      pill('all', scoped.length) +
      STATES.filter((s) => (s !== 'dead' && s !== 'done') || count(s) || state === s)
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
    const sub = row?.sub
    part('.ch-title').textContent = titleOf(row, open.name)
    part('.ch-title').title = open.name
    // A run with no line has only the time of its call.
    const lines =
      sub && !row.lines
        ? `<span>started ${ago(row.lastAt)}</span>`
        : `<span>${counted(row?.lines ?? open.lines, 'line')}</span><span>last line ${ago(row?.lastAt)}</span>`
    const card = home
      ? `<button type="button" class="ch-card" data-ch-card="${esc(home)}">${esc(cardName(home))}</button>`
      : '<span>no home card</span>'
    const chat = (/** @type {string} */ name, /** @type {string} */ text) =>
      `<button type="button" class="ch-card" data-ch-open="${esc(name)}">${esc(text)}</button>`
    part('.ch-meta').innerHTML = `<span class="ch-st ${now}"><i class="ch-dot ${now}"></i>${now}</span>
      ${
        sub
          ? `<span>${markOf(sub)}</span><span>of the chat ${chat(sub.of, sub.of)}</span>
      ${sub.parent ? `<span>started by ${chat(sub.parent, sub.parentTitle)}</span>` : ''}${lines}`
          : `${card}
      <span>${counted(row?.turns ?? open.turns, 'turn')}</span>${lines}`
      }`
    part('.ch-note').textContent =
      open.error ||
      (open.loading
        ? 'Reading the log…'
        : sub?.noLog
          ? sub.noLog
          : now === 'running'
            ? 'Live. New lines appear here as the agent writes.'
            : now === 'waiting'
              ? "The agent waits for an answer. Answer it in the chat's own tab."
              : sub
                ? 'Read only. The subagent no longer runs.'
                : 'Read only. New lines appear here if the chat runs again.')
    part('.ch-earlier').hidden = !open.more
  }

  const atEnd = () => open.log.scrollHeight - open.log.scrollTop - open.log.clientHeight < 80
  // A button of a next action would send its message to the tab in use, which can be another
  // chat. A jump to a fork's parent would switch that tab. The reader has neither.
  const strip = () => {
    for (const b of open.log.querySelectorAll('.next-btns, .fork-jump')) b.remove()
    // A subagent's log is mostly calls, so its groups start open. One the person closed stays so.
    if (!open.name.includes('/')) return
    for (const group of open.log.querySelectorAll('details.tool-group:not([data-opened])')) {
      group.open = true
      group.dataset.opened = '1'
    }
  }
  const settle = () => draw.settle(open.tab, Date.parse(open.messages.at(-1)?.at) || Date.now())

  /** Draws every line the panel holds into a new log. */
  function redraw() {
    const log = document.createElement('div')
    log.className = 'chat-log ch-log'
    logs.replaceChildren(log)
    open.log = log
    open.tab = draw.tab(open.name, log)
    draw.addAll(open.tab, open.messages)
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
    Object.assign(open, { start: data.start, more: data.more, lines: data.lines, turns: data.turns, next: data.next, buffer: [] })
    redraw()
    paintHead()
    followRun()
  }

  /** Adds the lines that a subagent wrote since the last read. A chat gets its lines as
   *  events; a subagent's row says that there are more. */
  async function followRun() {
    const at = open
    const row = openRow()
    if (!row?.sub || at.loading || at.reading || !at.tab) return
    if (at.next >= row.lines) {
      // The run ended: nothing in its log still counts.
      if (!row.sub.running) settle()
      return
    }
    at.reading = true
    const res = await fetch(`/api/chats/log?convo=${encodeURIComponent(at.name)}&after=${at.next}`).catch(() => null)
    const data = res?.ok ? await res.json().catch(() => null) : null
    at.reading = false
    if (!data || open !== at || at.loading) return
    const follow = atEnd()
    for (const m of data.messages) {
      at.messages.push(m)
      draw.add(at.tab, m)
    }
    at.next = data.next
    strip()
    if (follow) at.log.scrollTop = at.log.scrollHeight
    paintHead()
    // More can have come while this read was on its way.
    if (data.messages.length) followRun()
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
    const shown = Boolean(open) && mounted
    panel.hidden = !shown
    document.body.classList.toggle('ch-reading', shown)
    if (shown) panel.style.top = `${header.offsetHeight}px`
  }

  function show(name) {
    wanted = ''
    open = { name, messages: [], start: 0, more: false, lines: 0, turns: 0, next: 0, buffer: [], error: '' }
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

  /** Says what the person now sees. A replaced choice adds no step to Back. */
  function tell(replace = false) {
    told({ state, q: section.querySelector('.ch-search').value, all, log: open?.name ?? wanted }, replace)
  }

  /** The person opens a log, or closes the one that is open. */
  function pick(name) {
    if (name) show(name)
    else close()
    tell()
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
    // A call of the assistant is a new subagent's row.
    if (rows.get(name)?.kind === 'assistant' && m.from === 'tool') readSoon()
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
    // A subagent of the assistant started or ended.
    if (rows.get(name)?.kind === 'assistant') readSoon()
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
    else if (row) return void pick(row.dataset.chRow)
    else return
    // A new filter sorts the rows again.
    order = null
    paintList()
    tell()
  })
  section.addEventListener('keydown', (e) => {
    const row = e.target.closest('[data-ch-row]')
    if (!row || (e.key !== 'Enter' && e.key !== ' ')) return
    e.preventDefault()
    pick(row.dataset.chRow)
  })
  section.querySelector('.ch-search').addEventListener('input', () => {
    order = null
    paintList()
    tell(true)
  })
  // Only while the focus is here. Escape elsewhere answers a question of the chat pane.
  for (const el of [section, panel]) {
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || !open) return
      e.preventDefault()
      e.stopPropagation()
      pick('')
    })
  }
  panel.addEventListener('click', (e) => {
    const card = e.target.closest('[data-ch-card]')
    const other = /** @type {HTMLElement} */ (e.target).closest('[data-ch-open]')
    if (e.target.closest('.ch-close')) pick('')
    else if (other) pick(/** @type {HTMLElement} */ (other).dataset.chOpen)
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
    /** Calls `fn` with each new choice of pill, search, list length and open log. */
    watch(fn) {
      told = fn
    },
    /** Shows what the address names. */
    setView(view) {
      const search = section.querySelector('.ch-search')
      if (view.state !== state || view.all !== all || view.q !== search.value) {
        state = view.state
        all = view.all
        search.value = view.q
        order = null
        paintList()
      }
      if (view.log === (open?.name ?? wanted)) return
      wanted = ''
      if (!view.log) close()
      else if (loaded) show(view.log)
      else wanted = view.log
    },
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
      layout()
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
      // The runs of a cleared chat move with its log.
      else if (open?.name.startsWith(`${name}/`)) {
        close()
        tell(true)
      }
    },
    readList,
    paint,
    onChat,
    onDelta,
    onStatus,
    onBackground,
    onAsks,
    /** A subagent wrote a line. */
    onSubagents: readSoon,
  }
}
