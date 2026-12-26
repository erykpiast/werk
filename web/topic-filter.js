/**
 * #chat-assistant-topics: a click on a topic chip shows that topic alone, in place of the
 * assistant's whole chat. The lines come from the server, which reads the whole chat log, not
 * only the last lines that the pane holds. The bar above the lines names the topic and what
 * arrived elsewhere, and the composer names the topic that the next message goes to.
 *
 * The whole chat stays in its own element, hidden, so it keeps rendering live. The view of a
 * topic survives a reload of the page, and a reply shows in it while it streams.
 */
import { shownInAssistant } from './assistant-view.js'
import { textUnder, topicChip, topicOfText, topicSlot } from './topics.js'

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])

const classOf = (m) => (m.from === 'tool' ? 'tool-group thread-call' : `msg ${m.from}${m.error ? ' failed' : ''}${m.late ? ' late' : ''}`)

const atEndOf = (log) => log.scrollHeight - log.scrollTop - log.clientHeight < 80

/**
 * `chatLogs` holds the logs, `bar` and `to` are the two empty elements this fills. `bodyHTML`
 * draws one line as the whole chat does, `fullLog` is the assistant's own log element,
 * `isActive` says whether the assistant's tab is in focus, and `tasks` gives its background
 * tasks. `storageKey` names where the page keeps the view across a reload.
 */
export function createTopicFilter({ chatLogs, bar, to, bodyHTML, fullLog, isActive, tasks, storageKey }) {
  const threadEl = document.createElement('div')
  threadEl.className = 'chat-log thread'
  threadEl.hidden = true
  chatLogs.append(threadEl)

  let topic = null
  let lines = []
  /** Topic id -> the topic and how many replies and late results it got while hidden. */
  const news = new Map()
  /** The person took the topic off the composer. */
  let detached = false
  /** Where the whole chat was, to go back there. Null means at its end. */
  let held = null
  let asked = 0
  /** Block id -> the turn and the text so far of each reply block that still streams. */
  const streams = new Map()
  /** The streamed blocks that are finished: the next read of the thread holds them. */
  const finished = new Set()

  const shown = () => Boolean(topic) && isActive()

  const keep = () => {
    if (topic) sessionStorage.setItem(storageKey, JSON.stringify({ id: topic.id, detached }))
    else sessionStorage.removeItem(storageKey)
  }
  const kept = JSON.parse(sessionStorage.getItem(storageKey) || 'null')
  if (kept?.id) {
    topic = { id: kept.id }
    detached = Boolean(kept.detached)
  }

  function paintBar() {
    if (!shown()) return
    const running = tasks().filter((t) => topicOfText(t.description)?.id === topic.id)
    const names = running.map((t) => t.description).join(', ')
    const badges = [...news.values()]
      .map(
        (n) =>
          `<button type="button" class="fb-news topic-c${topicSlot(n.topic.id)}" data-news="${esc(n.topic.id)}" title="Show ${esc(n.topic.id)} ${esc(n.topic.slug ?? '')}">+${n.count} in ${esc(n.topic.id)}</button>`,
      )
      .join('')
    bar.innerHTML = `${topicChip(topic)}<span class="fb-count" title="${esc(names)}">${lines.length} ${lines.length === 1 ? 'message' : 'messages'} · ${running.length} running</span>${badges}<button type="button" class="fb-all">Show all (Esc)</button>`
  }

  /** Shows the thread or the whole chat, by the topic and the tab in focus. */
  function paint() {
    const on = shown()
    const appears = on && threadEl.hidden
    threadEl.hidden = !on
    bar.hidden = !on
    to.hidden = !on || detached
    // A tab that is not in focus keeps the whole chat hidden. Leave it so.
    const full = fullLog()
    if (full && isActive()) full.hidden = on
    if (!on) return
    // A hidden log has no height, so only now can it scroll to its end.
    if (appears) threadEl.scrollTop = threadEl.scrollHeight
    to.innerHTML = `<span>to</span>${topicChip(topic)}<button type="button" class="tt-x" title="Send with no topic" aria-label="Send with no topic">✕</button>`
    paintBar()
  }

  /** A reply that still streams, under its turn's lines, or at the end. */
  function paintStream(id) {
    const { turn, raw } = streams.get(id)
    const part = textUnder(raw, topic.id)
    if (!part) return
    let node = threadEl.querySelector(`[data-stream="${CSS.escape(id)}"]`)
    if (!node) {
      node = document.createElement('div')
      node.className = 'msg agent streaming'
      node.dataset.stream = id
      if (turn) node.dataset.turn = turn
      node.innerHTML = `${topicChip(topic)}<div class="txt raw"></div>`
      const above = turn ? [...threadEl.querySelectorAll(`[data-turn="${CSS.escape(turn)}"]`)].at(-1) : null
      if (above) above.after(node)
      else threadEl.append(node)
    }
    node.querySelector('.txt').textContent = part
  }

  function render(lastSaid, toEnd) {
    const atEnd = toEnd || atEndOf(threadEl)
    threadEl.innerHTML = lines
      .map((m) => `<div class="${classOf(m)}" data-at="${esc(m.at)}" data-turn="${esc(m.turn)}">${bodyHTML(m)}</div>`)
      .join('')
    // An offer from before the person's last message is closed, as in the whole chat.
    for (const offer of threadEl.querySelectorAll('.next-btns')) if (offer.parentElement.dataset.at < lastSaid) offer.remove()
    for (const id of streams.keys()) paintStream(id)
    if (atEnd) threadEl.scrollTop = threadEl.scrollHeight
  }

  /** Reads the thread again. A later read, or a change of topic, drops an earlier answer. */
  async function reload(toEnd = false) {
    if (!topic) return
    const mine = ++asked
    const res = await fetch(`/api/chat/topic?topic=${encodeURIComponent(topic.id)}`).catch(() => null)
    const data = res?.ok ? await res.json() : null
    if (!data || mine !== asked || !topic) return
    topic = data.topic
    lines = data.messages
    for (const id of finished) streams.delete(id)
    finished.clear()
    paint()
    render(data.lastSaid, toEnd)
  }

  function open(id) {
    const full = fullLog()
    if (!topic && full) held = full.scrollHeight - full.scrollTop - full.clientHeight < 80 ? null : full.scrollTop
    topic = news.get(id)?.topic ?? { id }
    lines = []
    threadEl.innerHTML = ''
    news.delete(id)
    detached = false
    keep()
    paint()
    return reload(true)
  }

  function close() {
    if (!topic) return
    topic = null
    lines = []
    news.clear()
    detached = false
    asked++
    threadEl.innerHTML = ''
    keep()
    paint()
    const full = fullLog()
    if (full && isActive()) full.scrollTop = held ?? full.scrollHeight
  }

  /** A part of a line of the assistant's conversation arrived, as the agent writes it. */
  function onDelta({ id, from, text, turn }) {
    if (from !== 'agent') return
    const so = streams.get(id)
    streams.set(id, { turn, raw: (so?.raw ?? '') + text })
    if (!shown()) return
    const atEnd = atEndOf(threadEl)
    paintStream(id)
    if (atEnd) threadEl.scrollTop = threadEl.scrollHeight
  }

  /** A line of the assistant's conversation arrived. */
  function onMessage(m) {
    // A finished block can be cut in two, one part per topic: the second carries `:t1`.
    if (m.from === 'agent' && m.id) finished.add(m.id.replace(/:t\d+$/, ''))
    if (!topic) return
    const id = m.topic?.id
    // The person's own words take their topic from the reply, so the server decides.
    if (m.from === 'you' || (m.from === 'result' && m.answer) || id === topic.id) {
      reload()
      return
    }
    if (!id || !(m.from === 'agent' || m.late) || !shownInAssistant(m)) return
    const seen = news.get(id)
    news.set(id, { topic: { ...seen?.topic, ...m.topic }, count: (seen?.count ?? 0) + 1 })
    paintBar()
  }

  chatLogs.addEventListener('click', (e) => {
    const chip = e.target.closest('.topic-chip[data-topic]')
    if (!chip) return
    // A chip on the line of a folded run would open the run too.
    e.preventDefault()
    open(chip.dataset.topic)
  })
  bar.addEventListener('click', (e) => {
    if (e.target.closest('.fb-all')) close()
    const badge = e.target.closest('[data-news]')
    if (badge) open(badge.dataset.news)
  })
  to.addEventListener('click', (e) => {
    if (!e.target.closest('.tt-x')) return
    detached = true
    keep()
    paint()
  })

  return {
    paint,
    paintBar,
    reload,
    close,
    onMessage,
    onDelta,
    shown,
    /** No turn runs, so nothing streams any more. */
    settle() {
      streams.clear()
      finished.clear()
    },
    /** The topic the next message goes to, or none. */
    sendTo: () => (shown() && !detached ? topic.id : undefined),
    /** A message went out. One with no topic would not show here, so the whole chat returns. */
    sent() {
      if (shown() && detached) close()
    },
  }
}
