/**
 * #ui-flow-tabs-address: the address of the Flow view. It names the tab, the card scope and
 * the filters of that tab, so a reload, Back, and a copied link show the same view.
 * Pure: text in, text out.
 *
 *   /flow                 Home, whole map
 *   /flow/<card>          Home, the subtree of one card
 *   /flow/<tab>?scope=<card>&<filters>
 *
 * A filter with its default value stays out of the address.
 */
import { STATES } from './chat-history-state.js'
import { WHAT } from './md.js'

/** @typedef {{ tab: string, scope: string, params: Record<string, any> }} FlowRoute */

export const TABS = ['home', 'subtrees', 'cards', 'agents']
export const STATUSES = ['open', 'proto', 'decided']
// #ui-flow-list: removed cards show under their own filter only, never under all.
export const CARD_FILTERS = ['all', ...STATUSES, 'stale', 'postponed', 'proposed', 'removed']

/** A column of the card list opens in its natural order: id and status up, time newest first. */
export const sortStart = (/** @type {string} */ sort) => (sort === 'last' ? 'desc' : 'asc')

const oneOf = (/** @type {string | null} */ value, /** @type {string[]} */ list, /** @type {string} */ other) =>
  value !== null && list.includes(value) ? value : other

/**
 * The filters of one tab, from a query. An unknown value reads as the default.
 * @param {string} tab
 * @returns {Record<string, any>}
 */
export function readParams(tab, search = '') {
  const q = new URLSearchParams(search)
  if (tab === 'subtrees') return { depth: oneOf(q.get('depth'), ['top', 'all'], 'top') }
  if (tab === 'cards') {
    const sort = oneOf(q.get('sort'), ['id', 'status', 'last'], 'last')
    return {
      filter: oneOf(q.get('filter'), CARD_FILTERS, 'all'),
      q: q.get('q') ?? '',
      sort,
      dir: oneOf(q.get('dir'), ['asc', 'desc'], sortStart(sort)),
    }
  }
  if (tab === 'agents') {
    return {
      state: oneOf(q.get('state'), ['all', ...STATES], 'all'),
      q: q.get('q') ?? '',
      all: q.get('all') === '1',
      log: q.get('log') ?? '',
    }
  }
  return {}
}

/**
 * `segment` is the decoded part of the path after `/flow/`, and `search` the query.
 * @returns {FlowRoute}
 */
export function readFlow(segment = '', search = '') {
  const tab = TABS.includes(segment) ? segment : 'home'
  const named = TABS.includes(segment) ? '' : segment
  const scope = named || new URLSearchParams(search).get('scope') || WHAT
  return { tab, scope, params: readParams(tab, search) }
}

/**
 * The address of a route, from `/flow` on.
 * @param {Partial<FlowRoute>} [route]
 */
export function flowPath({ tab = 'home', scope = WHAT, params = {} } = {}) {
  const q = new URLSearchParams()
  let path = '/flow'
  if (tab === 'home') {
    // A card with the id of a tab cannot stand in the path.
    if (scope !== WHAT && !TABS.includes(scope)) path += `/${encodeURIComponent(scope)}`
    else if (scope !== WHAT) q.set('scope', scope)
  } else {
    path += `/${tab}`
    if (scope !== WHAT) q.set('scope', scope)
  }
  const start = readParams(tab)
  if (params.sort) start.dir = sortStart(params.sort)
  for (const [key, first] of Object.entries(start)) {
    const value = params[key]
    if (value === undefined || value === first) continue
    q.set(key, value === true ? '1' : String(value))
  }
  const query = q.toString()
  return query ? `${path}?${query}` : path
}
