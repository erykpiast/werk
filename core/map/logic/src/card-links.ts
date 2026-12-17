import { deriveMarks, type PausedTrace, type StaleTrace } from './marks.ts'
import type { Card, KillCriterion, LinkType, MapState } from './state.ts'
import { isHeld } from './tree.ts'

/** One kill criterion of the open card, with the option it falls back to (#ui-kill-rows). */
export interface KillRow {
  /** The position of the criterion, counting from 1. */
  n: number
  criterion: KillCriterion
  fallback: { id: string; title: string } | null
}

/** One neighbour of the open card: the other node, and the reason on the link between them (#ui-card-links). */
export interface LinkRow {
  id: string
  title: string
  /** The reason on the link. Empty for a link that carries none. */
  reason: string
  /** The node's own text, shown in place of a reason for an option or for evidence. */
  text: string
  /** The link is held: one end is a proposed node. */
  held: boolean
}

export type LinkListName = 'refines' | 'alternative_to' | 'options' | 'evidence' | 'depends_on' | 'depended_on' | 'cited_by'

export interface LinkList {
  name: LinkListName
  rows: LinkRow[]
}

/** Why a depends_on target of the open card is not simply decided: its postponement, its reopen, or a mark that came from further away. */
export interface TargetNote {
  target: string
  title: string
  kind: 'postponed' | 'invalidated' | 'rejected' | 'amended' | 'chain'
  why: string
  at: string
}

export interface NoteView {
  /** The position of the note in the log, which is also its key. */
  line: number
  text: string
  actor: string
  /** Written about the words that the id had before it was proposed again. */
  earlier: boolean
}

/** The links, the explanation of each mark, and the thread of notes that follow the sub-cards. */
export interface LinkSections {
  kills: KillRow[]
  links: LinkList[]
  targets: TargetNote[]
  stale: StaleTrace[]
  paused: PausedTrace[]
  notes: NoteView[]
}

const textOf = (card: Card): string => (card.kind === 'option' ? card.whyNot : card.kind === 'source' ? card.finding : card.why)

export function linkSections(state: MapState, open: Card): LinkSections {
  const id = open.id
  const row = (other: string, reason: string, held: boolean, withText: boolean): LinkRow => {
    const node = state.cards.get(other)
    return { id: other, title: node?.title ?? other, reason, text: withText && node ? textOf(node) : '', held }
  }
  const lists: Record<LinkListName, LinkRow[]> = {
    refines: [],
    alternative_to: [],
    options: [],
    evidence: [],
    depends_on: [],
    depended_on: [],
    cited_by: [],
  }
  const parent = open.parent === null ? undefined : state.cards.get(open.parent)
  if (parent) lists.refines.push(row(parent.id, '', parent.ghost, false))
  const into: Partial<Record<`${LinkType}:${'from' | 'to'}`, LinkListName>> = {
    'alternative_to:from': 'alternative_to',
    'alternative_to:to': 'options',
    'supported_by:from': 'evidence',
    'supported_by:to': 'cited_by',
    'depends_on:from': 'depends_on',
    'depends_on:to': 'depended_on',
  }
  for (const link of state.links) {
    if (link.type === 'refines') continue
    const side = link.from === id ? 'from' : link.to === id ? 'to' : undefined
    const name = side && into[`${link.type}:${side}`]
    if (!side || !name) continue
    const other = side === 'from' ? link.to : link.from
    const withText = name === 'options' || name === 'evidence' || name === 'cited_by'
    lists[name].push(row(other, link.why, isHeld(state, link), withText))
  }
  const order: LinkListName[] = ['refines', 'alternative_to', 'options', 'evidence', 'depends_on', 'depended_on', 'cited_by']

  const marks = deriveMarks(state)
  const targets: TargetNote[] = []
  for (const link of state.links) {
    if (link.type !== 'depends_on' || link.from !== id) continue
    const target = state.cards.get(link.to)
    if (!target || target.ghost) continue
    const base = { target: target.id, title: target.title }
    const postponement = state.postponed.get(target.id)
    const reopened = state.changes.filter((change) => change.id === target.id).at(-1)
    if (postponement) targets.push({ ...base, kind: 'postponed', why: postponement.why, at: postponement.at })
    else if (reopened && (target.status !== 'decided' || marks.stale.has(target.id)))
      targets.push({ ...base, kind: reopened.kind, why: reopened.why, at: reopened.at })
    else if (marks.stale.has(target.id)) targets.push({ ...base, kind: 'chain', why: '', at: '' })
  }

  const notes = state.notes.filter((note) => note.id === id).map(({ text, actor, earlier, line }) => ({ text, actor, earlier, line }))
  return {
    kills:
      open.kind === 'card'
        ? open.kills.map((criterion, index) => {
            const option = criterion.fallback ? state.cards.get(criterion.fallback) : undefined
            return { n: index + 1, criterion, fallback: option ? { id: option.id, title: option.title } : null }
          })
        : [],
    links: order.filter((name) => lists[name].length > 0).map((name) => ({ name, rows: lists[name] })),
    targets,
    stale: marks.staleTraces.get(id) ?? [],
    paused: marks.pausedTraces.get(id) ?? [],
    notes,
  }
}
