// The drawers of the board view, in one place: what is open, how it closes, and the frame each
// one has. See #ui-board. Pure: every function takes its data and returns a value or HTML.
//
// Three levels. 1 is the bottom drawer of a stage or a step, under the run map. 2 is the drawer
// of one row inside it: at the right, or, for a ticket, under the short board. 3 is the session
// log at the right of the ticket drawer. Each can be large, and then what is beside it is only a
// teaser: a click on the teaser closes the drawer. Escape closes the innermost one.

import { esc } from './ticket-view.js'

/** Below this window height the bottom drawer opens large: at 900 px its content does not fit
 *  under the run map. */
export const SHORT_PAGE = 1100

/**
 * What the board view shows. `at`: a stage or step. `item`: a row of it. `sess`: a session in
 * the ticket drawer. `big`: the levels a person made large or small.
 * @typedef {{ run: string | null, at: string | null, item: string | null, sess: string | null,
 *   tab: string | null, big: Record<string, boolean> }} State
 */

/** @returns {State} */
export const closed = () => ({ run: null, at: null, item: null, sess: null, tab: null, big: {} })

const TABS = ['ticket', 'pipeline', 'report']

/** The state the address holds, from its query string.
 * @param {string} search
 * @returns {State} */
export function readAddress(search) {
  const q = new URLSearchParams(search)
  const at = q.get('at')
  const tab = q.get('tab')
  /** @type {Record<string, boolean>} */
  const big = {}
  for (const c of q.get('big') ?? '') big[c] = true
  for (const c of q.get('small') ?? '') big[c] = false
  return {
    run: q.get('run'),
    at,
    item: at ? q.get('item') : null,
    sess: q.get('sess'),
    tab: tab !== null && TABS.includes(tab) ? tab : null,
    big,
  }
}

/** The query string of a state, empty for a closed view.
 * @param {State} s */
export function writeAddress(s) {
  const q = new URLSearchParams()
  for (const k of /** @type {const} */ (['run', 'at', 'item', 'sess', 'tab'])) {
    const value = s[k]
    if (value) q.set(k, value)
  }
  const levels = (/** @type {boolean} */ want) =>
    Object.keys(s.big)
      .filter((k) => s.big[k] === want)
      .sort()
      .join('')
  if (levels(true)) q.set('big', levels(true))
  if (levels(false)) q.set('small', levels(false))
  const text = q.toString()
  return text ? `?${text}` : ''
}

/** Whether a level is large. The bottom drawer is large on a short page until a person says
 *  otherwise.
 * @param {State} s
 * @param {number} level
 * @param {number} height */
export const isBig = (s, level, height) => s.big[level] ?? (level === 1 && height < SHORT_PAGE)

/** The level a click of Escape closes, or 0 when nothing is open. `ticket`: a ticket is open.
 * @param {State} s
 * @param {unknown} ticket */
export const innermost = (s, ticket) => (s.sess ? 3 : ticket || s.item ? 2 : s.at ? 1 : 0)

/** The state after the drawer of one level closed, with every drawer inside it.
 * @param {State} s
 * @param {number} level
 * @returns {State} */
export function closeLevel(s, level) {
  const big = { ...s.big }
  delete big[3]
  if (level <= 2) delete big[2]
  if (level === 3) return { ...s, sess: null, big }
  if (level === 2) return { ...s, item: null, sess: null, tab: null, big }
  return { ...closed(), run: s.run }
}

/** The state with another stage or step open. A large bottom drawer stays large.
 * @param {State} s
 * @param {string} at
 * @param {string | null} [item]
 * @returns {State} */
export function openAt(s, at, item = null) {
  /** @type {Record<string, boolean>} */
  const big = s.big[1] === undefined ? {} : { 1: s.big[1] }
  return { ...s, at, item, sess: null, tab: null, big }
}

/** The first line of a drawer: its place, its state, the size button and the close button; the
 *  title is under it. `badge` and `extra` are HTML.
 * @param {{ id: string, title: string, level: number, big: boolean, badge?: string, extra?: string,
 *   live?: boolean }} head */
export function headHTML({ id, title, level, big, badge = '', extra = '', live = false }) {
  return `<div class="td-head">
    <div class="td-headrow">
      <span class="td-id">${esc(id)}</span>${live ? '<span class="pulse" title="Running now"></span>' : ''}
      <span class="td-headfill"></span>${badge}${extra}
      <button type="button" class="dr-size" data-big="${level}" title="${big ? 'Make this drawer smaller' : 'Make this drawer large'}" aria-label="${big ? 'Make this drawer smaller' : 'Make this drawer large'}">${big ? '⤡' : '⤢'}</button>
      <button type="button" class="td-close" data-close="${level}" title="Close (Esc)" aria-label="Close">×</button>
    </div>
    <h2>${esc(title)}</h2>
  </div>`
}

/** `left` beside the drawer `right`. With the drawer large, `left` is a teaser.
 * @param {string} left
 * @param {string} right
 * @param {{ teaser: string, level: number, big: boolean }} opts */
export function splitHTML(left, right, { teaser, level, big }) {
  if (!right) return `<div class="split"><div class="dr-left">${left}</div></div>`
  return `<div class="split has${big ? ' bigR' : ''}">${
    big
      ? `<button type="button" class="teaser vert" data-close="${level}" title="Close the drawer and show the ${esc(teaser)} again"><span>‹ ${esc(teaser)}</span></button>`
      : ''
  }<div class="dr-left"${big ? ' hidden' : ''}>${left}</div><div class="rdraw" data-level="${level}">${right}</div></div>`
}

/** The closed form of what a large drawer covers, as one line. `parts` is HTML.
 * @param {{ level: number, label: string, title: string, parts?: string }} teaser */
export function teaserHTML({ level, label, title, parts = '' }) {
  return `<button type="button" class="teaser flat" data-close="${level}" title="${esc(title)}"><span>‹ ${esc(label)}</span>${parts}</button>`
}
