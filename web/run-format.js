// One format for each kind of value of the run view, and the small parts every section shares:
// states, numbers cells, tables and filter chips. See #ui-board. Pure.

import { esc } from './ticket-view.js'

/** What a value shows when no record holds it. */
export const NR = '<i class="nr">not recorded</i>'

const pad = (/** @type {number} */ n) => String(n).padStart(2, '0')
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "12 Nov 14:05", in the reader's own time zone.
 * @param {string | undefined} at */
export function when(at) {
  const d = new Date(at ?? '')
  return Number.isNaN(d.getTime()) ? NR : `${d.getDate()} ${MONTHS[d.getMonth()]} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** @param {number | null | undefined} ms */
export function dur(ms) {
  if (ms === undefined || ms === null) return NR
  if (ms < 1000) return `${Math.max(0.1, ms / 1000).toFixed(1)}s`
  const s = Math.round(ms / 1000)
  if (s < 60) return `${s}s`
  if (s < 3600) return `${Math.floor(s / 60)}m ${pad(s % 60)}s`
  return `${Math.floor(s / 3600)}h ${pad(Math.floor(s / 60) % 60)}m`
}

export const num = (/** @type {number | string} */ n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')

export const money = (/** @type {number | null | undefined} */ n) =>
  n === undefined || n === null ? NR : `$${n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`

export const many = (/** @type {number} */ n, /** @type {string} */ one, more = `${one}s`) => `${num(n)} ${n === 1 ? one : more}`

const short = (/** @type {string} */ m) => m.replace('claude-', '').replace(/\[.*\]$/, '')

/** One model by its name, more than one by their families.
 * @param {string[] | undefined} list */
export function models(list) {
  if (!list?.length) return NR
  if (list.length === 1) return esc(short(String(list[0])))
  return esc([...new Set(list.map((m) => short(m).replace(/-\d.*$/, '')))].join(', '))
}

/** The one word for each state. `you`: a person must act. `wait`: its turn comes by itself. */
/** @type {Record<string, string>} */
export const WORD = {
  done: 'done',
  run: 'running',
  fail: 'failed',
  you: 'needs you',
  wait: 'waits',
  idle: 'not started',
  none: 'not used',
  new: 'not built',
}
/** @type {Record<string, string>} */
const GLYPH = { done: '✓', fail: '✕', you: '‖' }

export const ico = (/** @type {string} */ st) => `<span class="s-${st} sico">${GLYPH[st] ?? ''}</span>`
export const dot = (/** @type {string} */ st) => `<i class="s-${st} sdot"></i>`
export const badge = (/** @type {string} */ st, /** @type {string | undefined} */ text = WORD[st]) =>
  `<span class="td-col s-${st} sbadge">${esc(text)}</span>`

/**
 * @param {string} st
 * @param {string} sentence
 */
export function banner(st, sentence, sub = '', since = '') {
  return `<div class="banner s-${st}">${ico(st)}<div><div class="sent">${sentence}</div><div class="sub">${sub}</div></div><div class="since">${since}</div></div>`
}

/** The cells of numbers under a banner: `[label, value, tip?]`.
 * @param {Array<Array<string | number>>} cells */
export const stats = (cells) =>
  `<div class="stats">${cells.map(([k, v, tip]) => `<div${tip ? ` title="${esc(String(tip))}"` : ''}><span>${k}</span><b>${v}</b></div>`).join('')}</div>`

/** The six numbers of a stage or a step. A step no agent does says so, not "0".
 * @param {import('../src/run-view.ts').Facts} f
 * @param {string} kind */
export function factCells(f, kind, { running = false } = {}) {
  const none = kind !== 'agent' && !f.sessions ? 'no agent' : undefined
  // No session, so no cost and no model: that is not a value that a record lost.
  const empty = none ?? (f.sessions ? NR : 'no session')
  return stats([
    ['Started', f.start ? when(f.start) : NR],
    ['Ended', running ? '<span class="pulse"></span> running' : f.end ? when(f.end) : NR],
    ['Time used', dur(f.ms), 'The sum of the run times of its sessions or program runs'],
    ['Sessions', f.sessions ? num(f.sessions) : (none ?? '0')],
    ['Cost', f.cost === undefined ? empty : money(f.cost)],
    ['Model', f.models.length ? models(f.models) : empty],
  ])
}

/**
 * @typedef {{ h: string, w?: string }} Column
 * @typedef {{ cells: Array<string | number>, attr?: string, on?: boolean }} Row
 */

/** `cols`: `{ h, w? }`; a column with `w: 'wide'` hides while a drawer is beside the table.
 * @param {Column[]} cols
 * @param {Row[]} rows */
export function table(cols, rows, empty = 'No record.') {
  const cls = (/** @type {Column | undefined} */ c) => (c?.w ? ` class="${c.w}"` : '')
  const head = cols.map((c) => `<th${cls(c)}>${c.h}</th>`).join('')
  const body = rows.length
    ? rows
        .map(
          (r) =>
            `<tr ${r.attr ?? ''}${r.on ? ' class="on"' : ''}${r.attr ? ' tabindex="0"' : ''}>${r.cells.map((v, i) => `<td${cls(cols[i])}>${v}</td>`).join('')}</tr>`,
        )
        .join('')
    : `<tr><td colspan="${cols.length}" class="dim">${empty}</td></tr>`
  return `<table class="tb3"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`
}

/** Filter chips: `[value, label, count]`. The first is on until a person picks another.
 * @param {string} key
 * @param {Array<[string, string, number]>} options
 * @param {string} [current] */
export function chips(key, options, current) {
  const on = current ?? options[0]?.[0]
  return `<div class="chips">${options
    .map(
      ([v, label, count]) =>
        `<button type="button" class="chip${v === on ? ' on' : ''}" data-filter="${key}" data-v="${v}" aria-pressed="${v === on}">${label} <b>${num(count)}</b></button>`,
    )
    .join('')}</div>`
}

export const sec = (/** @type {string} */ title, /** @type {string} */ html) =>
  html ? `<div class="td-sec"><h4>${title}</h4>${html}</div>` : ''
export const note = (/** @type {string} */ html) => `<div class="nt">${html}</div>`
export const h4 = (/** @type {string} */ text) => `<div class="h4">${text}</div>`
export const clip = (/** @type {string | undefined} */ text) => `<span class="clip">${esc(text)}</span>`

/** A link to another stage or step, with a row of it. */
export const stepLink = (/** @type {string} */ at, /** @type {string} */ label, /** @type {string} */ item = '') =>
  `<button type="button" class="td-tref" data-nav="${at}"${item ? ` data-item="${esc(item)}"` : ''}>${label}</button>`
