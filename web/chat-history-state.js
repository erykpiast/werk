/**
 * #chat-history: the rules of the Flow view's list of chats. Which state a chat is in, which
 * rows show and in what order, and how a line that arrives changes its row. Pure: rows in,
 * rows or text out.
 */
import { shownInAssistant } from './assistant-view.js'
import { stripTopic } from './topics.js'

/** In the order the list shows them. The server has no state for a finished chat. */
export const STATES = ['running', 'waiting', 'dead', 'open', 'parked']

/** How many rows show before "show all". Running and waiting rows always fit. */
export const SHOWN = 6

const BUSY = ['thinking', 'running', 'writing']

/** `asked` says that a question of this chat is open. `open` says that its tab is on the strip
 *  of this browser, which is the only place that knows it. */
export function stateOf(row, { open, asked }) {
  if (asked || row.status === 'asking') return 'waiting'
  if (BUSY.includes(row.status) || row.background > 0) return 'running'
  if (row.dead || row.status === 'dead') return 'dead'
  return open ? 'open' : 'parked'
}

export const isActive = (state) => state === 'running' || state === 'waiting'

/** A chat is in a scope if its home card is in the subtree. No ids is the whole map. */
export const inScope = (row, ids) => !ids || Boolean(row.home && ids.has(row.home))

/** The search reads the title, the home card and the name. */
export function matches(row, query) {
  const q = query.trim().toLowerCase()
  if (!q) return true
  return [row.title, row.name, row.home && `#${row.home}`].some((s) => s?.toLowerCase().includes(q))
}

function byState(a, b) {
  return STATES.indexOf(a.state) - STATES.indexOf(b.state) || (b.lastAt ?? '').localeCompare(a.lastAt ?? '')
}

/**
 * The order of the rows. With no order yet: by state, then the latest first. With one, each row
 * keeps its place while it changes, so a row does not move under the pointer. A new chat goes
 * on top, and so does one that starts to run or wait below the rows that show.
 */
export function arrange(previous, rows) {
  if (!previous) return [...rows].sort(byState).map((r) => r.name)
  const byName = new Map(rows.map((r) => [r.name, r]))
  const kept = previous.filter((n) => byName.has(n))
  const known = new Set(kept)
  const fresh = rows.filter((r) => !known.has(r.name)).sort(byState)
  const order = [...fresh.map((r) => r.name), ...kept]
  const hidden = order.slice(shownCount(rows)).filter((n) => isActive(byName.get(n).state))
  return hidden.length ? [...hidden, ...order.filter((n) => !hidden.includes(n))] : order
}

export const shownCount = (rows) => Math.max(SHOWN, rows.filter((r) => isActive(r.state)).length)

export const firstLine = (text) =>
  stripTopic(text)
    .split('\n')
    .find((l) => l.trim())
    ?.trim()
    .slice(0, 160) ?? ''

/** A row with a finished line of its chat. A line the pane hides changes nothing, and so does
 *  a line the row already counts. */
export function withLine(row, m) {
  if (row.kind === 'assistant' && !shownInAssistant(m)) return row
  if (row.lastAt && m.at <= row.lastAt) return row
  const said = m.from === 'you'
  return {
    ...row,
    lines: row.lines + 1,
    turns: row.turns + (said ? 1 : 0),
    lastAt: m.at,
    preview: m.from === 'agent' || m.from === 'tool' ? firstLine(m.text) : row.preview,
    title: row.title || (said ? firstLine(m.text).slice(0, 80) : ''),
  }
}

/** How long ago the last line came. */
export function ago(at, now = Date.now()) {
  if (!at) return '—'
  const minutes = Math.floor((now - Date.parse(at)) / 60_000)
  if (minutes < 1) return 'now'
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 48) return `${hours}h ago`
  return `${Math.floor(hours / 24)}d ago`
}
