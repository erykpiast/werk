import { diffSegments, type Seg } from './diff.ts'
import { checkOps, type OpRow, splitBlocks } from './ops.ts'
import { takenBy } from './removal.ts'
import { type Card, isRoot, type MapState, type PendingWords } from './state.ts'

// What a card page draws for a pending change: the marks of a proposal, the text the card will have, and the offer of a removal (#align-diff-look, #align-diff-result, #ui-remove-btn).

/** One line of a list or a heading that a proposal changes: its marker, and its words with the changed ones marked. */
export interface MarkedLine {
  kind: 'same' | 'changed' | 'added' | 'removed'
  lead: string
  segs: Seg[]
}

/** One block of the body in the Changes reading. */
export type ChangeBlock =
  | { type: 'kept'; text: string }
  | { type: 'added'; text: string }
  | { type: 'removed'; text: string }
  /** A reworded paragraph: only the changed words are marked. */
  | { type: 'words'; segs: Seg[] }
  /** A list or a heading changed item by item. */
  | { type: 'lines'; lines: MarkedLine[] }

/** One part of the body in the After reading: a block with a bar when it changed, or a run of removed blocks that collapses into one line. */
export type AfterItem = { type: 'block'; text: string; changed: boolean } | { type: 'removed'; blocks: string[] }

export type Reading = 'before' | 'changes' | 'after'

/** A pending change of words, read three ways. */
export interface PendingEditView {
  kind: 'words'
  /** The marked title and reason, or null when the proposal leaves them alone. */
  title: Seg[] | null
  why: Seg[] | null
  /** The marked body, or null when the proposal leaves it alone. */
  body: ChangeBlock[] | null
  after: { title: string; titleChanged: boolean; why: string; whyChanged: boolean; items: AfterItem[] }
  /** The other things the proposal changes, each as one plain sentence. */
  extras: string[]
  /** The share of the words in the proposal that changed, from 0 to 1. */
  share: number
  /** The reading the card opens on: After when at least half of the words changed, else Changes. */
  reading: Exclude<Reading, 'before'>
}

/** A pending removal: whether the children move up instead of leaving, and how many cards leave. */
export interface PendingRemovalView {
  kind: 'removal'
  reparent: boolean
  cards: number
  children: number
}

export type PendingView = PendingEditView | PendingRemovalView

/** What the ✕ on a real card offers: the count of each answer and the parent that the children would move up to. */
export interface RemoveOffer {
  /** The cards that leave with the card and its whole subtree, the card included. */
  cards: number
  /** The direct children that a reparent keeps. */
  children: number
  parent: { id: string; title: string } | null
}

const LIST = /^\s*(?:[-*+]|\d{1,9}[.)])\s+/
const HEADING = /^\s{0,3}#{1,6}\s+/
const FENCE = /^\s*(?:```|~~~)/

const wordCount = (text: string): number => text.split(/\s+/).filter((word) => word !== '').length
const segWords = (segs: readonly Seg[]): number => segs.filter((seg) => seg.kind !== 'same').reduce((sum, seg) => sum + wordCount(seg.text), 0)

type Shape = 'list' | 'heading' | 'code' | 'paragraph'

/** A list or a heading is marked line by line, so its shape says whether two blocks pair up (#align-diff-look). */
function shapeOf(block: string): Shape {
  const lines = block.split('\n')
  if (FENCE.test(lines[0] ?? '')) return 'code'
  if (lines.every((line) => LIST.test(line))) return 'list'
  if (lines.every((line) => HEADING.test(line))) return 'heading'
  return 'paragraph'
}

const split = (line: string): { lead: string; text: string } => {
  const lead = LIST.exec(line)?.[0] ?? HEADING.exec(line)?.[0] ?? ''
  return { lead, text: line.slice(lead.length) }
}

/** The lines that both versions hold in the same order, as pairs of positions. */
function commonLines(a: readonly string[], b: readonly string[]): [number, number][] {
  const table = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0))
  const at = (i: number, j: number) => table[i]?.[j] ?? 0
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--) {
      const row = table[i]
      if (row) row[j] = a[i] === b[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1))
    }
  const pairs: [number, number][] = []
  let i = 0
  let j = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) pairs.push([i++, j++])
    else if (at(i + 1, j) >= at(i, j + 1)) i++
    else j++
  }
  return pairs
}

/** The old and new items of a list or a heading pair up one by one, so one added, removed or reworded item is marked alone. */
function pairLines(before: string, after: string): MarkedLine[] {
  const old = before.split('\n')
  const next = after.split('\n')
  const out: MarkedLine[] = []
  const gap = (from: number, to: number, nextFrom: number, nextTo: number) => {
    const removed = old.slice(from, to)
    const added = next.slice(nextFrom, nextTo)
    const paired = Math.min(removed.length, added.length)
    for (let k = 0; k < paired; k++) {
      const [was, now] = [split(removed[k] as string), split(added[k] as string)]
      out.push({ kind: 'changed', lead: now.lead, segs: diffSegments(was.text, now.text, { rewrite: true }) })
    }
    for (const line of removed.slice(paired)) {
      const { lead, text } = split(line)
      out.push({ kind: 'removed', lead, segs: [{ kind: 'del', text }] })
    }
    for (const line of added.slice(paired)) {
      const { lead, text } = split(line)
      out.push({ kind: 'added', lead, segs: [{ kind: 'add', text }] })
    }
  }
  let [i, j] = [0, 0]
  for (const [pi, pj] of commonLines(old, next)) {
    gap(i, pi, j, pj)
    const { lead, text } = split(next[pj] as string)
    out.push({ kind: 'same', lead, segs: [{ kind: 'same', text }] })
    ;[i, j] = [pi + 1, pj + 1]
  }
  gap(i, old.length, j, next.length)
  return out
}

/** A reworded block as blocks of the Changes reading. A block that changes shape shows the old block removed and the new block added. */
function elaborated(before: string, after: string): ChangeBlock[] {
  const [was, now] = [shapeOf(before), shapeOf(after)]
  if (was !== now)
    return [
      { type: 'removed', text: before },
      { type: 'added', text: after },
    ]
  if (was === 'list' || was === 'heading') return [{ type: 'lines', lines: pairLines(before, after) }]
  return [{ type: 'words', segs: diffSegments(before, after, { rewrite: true }) }]
}

const changeWords = (block: ChangeBlock): number => {
  if (block.type === 'kept') return 0
  if (block.type === 'added' || block.type === 'removed') return wordCount(block.text)
  if (block.type === 'words') return segWords(block.segs)
  return block.lines.reduce((sum, line) => sum + (line.kind === 'same' ? 0 : segWords(line.segs)), 0)
}

/** The rows of the body diff, or a whole removal and addition when the ops no longer fit the body. */
function rowsOf(card: Card, pending: PendingWords): OpRow[] {
  const checked = checkOps(card.body, pending.ops ?? [])
  if (checked.ok) return checked.rows
  return [
    ...splitBlocks(card.body).map((old): OpRow => ({ kind: 'removed', old })),
    ...splitBlocks(pending.body ?? '').map((text): OpRow => ({ kind: 'added', new: text })),
  ]
}

function changeBlocks(rows: readonly OpRow[]): ChangeBlock[] {
  return rows.flatMap((row): ChangeBlock[] =>
    row.kind === 'kept'
      ? [{ type: 'kept', text: row.text }]
      : row.kind === 'added'
        ? [{ type: 'added', text: row.new }]
        : row.kind === 'removed'
          ? [{ type: 'removed', text: row.old }]
          : elaborated(row.old, row.new),
  )
}

function afterItems(rows: readonly OpRow[]): AfterItem[] {
  const items: AfterItem[] = []
  for (const row of rows) {
    const last = items.at(-1)
    if (row.kind === 'removed') {
      if (last?.type === 'removed') last.blocks.push(row.old)
      else items.push({ type: 'removed', blocks: [row.old] })
    } else if (row.kind === 'kept') items.push({ type: 'block', text: row.text, changed: false })
    else items.push({ type: 'block', text: row.new, changed: true })
  }
  return items
}

function extrasOf(card: Card, pending: PendingWords): string[] {
  const extras: string[] = []
  if (pending.who !== undefined) extras.push(`Who decides changes from ${card.who ?? 'nobody'} to ${pending.who}.`)
  if (pending.noBasis !== undefined) extras.push(`The reason for having no basis changes to: ${pending.noBasis || 'none'}.`)
  if (pending.unchallenged !== undefined) extras.push(`The statement that no option was weighed changes to: ${pending.unchallenged || 'none'}.`)
  for (const reason of pending.reasons) extras.push(`The reason on the link to #${reason.to} changes to: ${reason.why}`)
  return extras
}

/** A pending change of words in the three readings, with the reading that the card opens on. */
export function editView(card: Card, pending: PendingWords): PendingEditView {
  const title = pending.title !== undefined && pending.title !== card.title ? diffSegments(card.title, pending.title, { rewrite: true }) : null
  const why = pending.why !== undefined && pending.why !== card.why ? diffSegments(card.why, pending.why, { rewrite: true }) : null
  const rows = pending.ops === undefined ? null : rowsOf(card, pending)
  const body = rows === null ? null : changeBlocks(rows)
  const next = { title: pending.title ?? card.title, why: pending.why ?? card.why, body: pending.body ?? card.body }
  const changed =
    (title === null ? 0 : segWords(title)) + (why === null ? 0 : segWords(why)) + (body ?? []).reduce((sum, block) => sum + changeWords(block), 0)
  const total = wordCount(`${card.title} ${card.why} ${card.body}`) + wordCount(`${next.title} ${next.why} ${next.body}`)
  const share = total === 0 ? 0 : Math.min(1, changed / total)
  return {
    kind: 'words',
    title,
    why,
    body,
    after: {
      title: next.title,
      titleChanged: title !== null,
      why: next.why,
      whyChanged: why !== null,
      items: rows === null ? splitBlocks(card.body).map((text) => ({ type: 'block', text, changed: false })) : afterItems(rows),
    },
    extras: extrasOf(card, pending),
    share,
    reading: share >= 0.5 ? 'after' : 'changes',
  }
}

const cardsIn = (state: MapState, nodes: readonly string[]): number => nodes.filter((node) => state.cards.get(node)?.kind === 'card').length

/** The pending change of a card as the page draws it, or null when the card holds none. */
export function pendingView(state: MapState, card: Card): PendingView | null {
  const pending = card.pending
  if (pending === null) return null
  if (pending.kind === 'words') return editView(card, pending)
  const taken = takenBy(state, card.id, pending.reparent)
  return { kind: 'removal', reparent: pending.reparent, cards: cardsIn(state, taken.nodes), children: taken.reparented.length }
}

/** What the ✕ offers for a real card or option, or null for a node that has none: a proposed node, and the top cards. */
export function removeOffer(state: MapState, card: Card): RemoveOffer | null {
  if (card.ghost || isRoot(card.id)) return null
  const whole = takenBy(state, card.id, false)
  const keep = takenBy(state, card.id, true)
  const parent = card.parent === null ? undefined : state.cards.get(card.parent)
  return {
    cards: cardsIn(state, whole.nodes),
    children: keep.reparented.length,
    parent: parent ? { id: parent.id, title: parent.title } : null,
  }
}
