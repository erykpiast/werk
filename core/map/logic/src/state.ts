import type { Op } from './ops.ts'

export const NODE_KINDS = ['card', 'option', 'source', 'excerpt'] as const
export const LINK_TYPES = ['refines', 'depends_on', 'supported_by', 'alternative_to'] as const
export const WHO = ['you', 'me', 'prototype'] as const

export type NodeKind = (typeof NODE_KINDS)[number]
export type LinkType = (typeof LINK_TYPES)[number]
export type Who = (typeof WHO)[number]
export type CardStatus = 'open' | 'proto' | 'decided'

export const KILL_FORMS = ['metric', 'manual', 'no-metric', 'revisit'] as const
export const KILL_REASONS = ['unclear', 'cheap', 'slow', 'values', 'constraint'] as const
export const KILL_STATES = ['monitored', 'unmonitored', 'fired'] as const

export type KillForm = (typeof KILL_FORMS)[number]
export type KillReason = (typeof KILL_REASONS)[number]
export type KillState = (typeof KILL_STATES)[number]

/** What must become true to revisit a decision, in one of four forms. A field the form does not use is empty. */
export interface KillCriterion {
  form: KillForm
  source: string
  metric: string
  threshold: string
  window: string
  /** The fewest samples that make a metric reading count, or 0 when the form has none. */
  minSample: number
  text: string
  reason: KillReason | ''
  reviewDate: string
  /** The id of a rejected option that becomes the choice when the criterion fires, or an empty string. */
  fallback: string
  /** The recorded state of the criterion, or null before one is recorded. */
  state: KillState | null
  detail: string
}

/** A value of an event field is one of a fixed list. */
export const oneOf = <T extends string>(list: readonly T[], value: unknown): value is T =>
  typeof value === 'string' && (list as readonly string[]).includes(value)

/** Where an excerpt's words sit in a conversation: one spoken message, and the span inside it (#map-excerpt-pointer). */
export interface Pointer {
  conversation: string
  /** The agent session that heard the message. It leads to the raw transcript when that is still on disk. */
  session: string
  /** The message position among all lines of the chat log, counted from zero. */
  message: number
  /** The first character of the span inside the message. */
  start: number
  /** The character after the last one of the span. */
  end: number
  speaker: 'person' | 'agent'
  /** When the message was written. */
  time: string
}

/** A node of the map: a card, or an option, a source or an excerpt that sits beside the cards. */
export interface Card {
  id: string
  kind: NodeKind
  title: string
  why: string
  body: string
  status: CardStatus
  who: Who | null
  /** The card above this one in the tree. Options and sources have none. */
  parent: string | null
  /** A proposed node: in the log and drawn, but in no count until the person accepts it. */
  ghost: boolean
  /** An option's reason for losing. */
  whyNot: string
  url: string
  /** What a source found. */
  finding: string
  /** The written reason for waiving the basis, or an empty string. */
  noBasis: string
  /** The written reason for weighing no option, or an empty string. */
  unchallenged: string
  /** The kill criteria, in the order they were recorded. A criterion is named by its position, counting from 1. */
  kills: KillCriterion[]
  /** A change that waits for the person on a real card. A card holds at most one. */
  pending: PendingChange | null
  /** Where an excerpt's words were said. Every other node has none. */
  pointer: Pointer | null
}

/** A removal that an agent proposed. The card stays in the map until the person accepts it. */
export interface PendingRemoval {
  kind: 'removal'
  /** The direct children move up to the card's parent instead of leaving with it. */
  reparent: boolean
}

/** A new reason that a proposal stages for one existing depends_on link of the card. */
export interface ReasonChange {
  to: string
  why: string
}

/** A change to the words, to who decides or to a link reason that an agent proposed. A field the proposal leaves alone is undefined. */
export interface PendingWords {
  kind: 'words'
  title?: string
  why?: string
  /** The ops on the blocks of the old body, and the new body that they make. */
  ops?: Op[]
  body?: string
  who?: Who
  noBasis?: string
  unchallenged?: string
  reasons: ReasonChange[]
}

export type PendingChange = PendingRemoval | PendingWords

export interface Link {
  from: string
  to: string
  type: LinkType
  /** What the card takes from the other card. Required on depends_on. */
  why: string
}

/** A log line that broke a rule. The fold applied nothing for it. */
export interface SetAside {
  /** The position of the line in the log, counting from 1. */
  line: number
  rule: string
}

/** What one removal in force took, kept so that its restore brings back exactly that. */
export interface Removal {
  /** The node the removal named. */
  id: string
  /** Every node it took, the named one first. */
  nodes: string[]
  /** The direct children that it moved up to the named node's parent. */
  reparented: string[]
  /** The parent of the named node when it left, and the place the reparented children moved to. */
  parent: string | null
  /** When the removal was made, as the log's own timestamp. */
  at: string
}

/** One note on the thread of an id. */
export interface Note {
  id: string
  text: string
  /** Who wrote it, as the log records the actor. */
  actor: string
  /** The position of the note in the log, counting from 1. */
  line: number
  /** The id was proposed again after this note, so it was written about earlier words. */
  earlier: boolean
}

/** A change to a card that marks the next hop: a reopen as invalidated or rejected, or an amend (#map-marks). */
export interface Change {
  /** The card that changed. */
  id: string
  kind: 'invalidated' | 'rejected' | 'amended'
  /** The text typed with the change. */
  why: string
  at: string
  /** The position of the change in the log, counting from 1. */
  line: number
}

/** A postponement in force on a card, from the reopen that made it. */
export interface Postponement {
  why: string
  at: string
  line: number
}

export const linkKey = (link: { from: string; to: string; type: string }) => `${link.type}\u0000${link.from}\u0000${link.to}`

export interface MapState {
  cards: Map<string, Card>
  links: Link[]
  /** Node ids in the order the log added them. */
  order: string[]
  /** The position of each node in the log's order of adds, removed nodes included. */
  rank: Map<string, number>
  /** The rank the next add takes. */
  nextRank: number
  /** Nodes that a removal took out. A read that knows nothing of removals never looks here. */
  removed: Map<string, Card>
  /** The removals in force, oldest first. */
  removals: Removal[]
  /** Links that have a removed node at an end. They wait here and go live again when both ends are back. */
  outLinks: Link[]
  /** How many log lines have an event type that no rule folds. The fold passes over them and keeps them in the log. */
  passedOver: number
  setAside: SetAside[]
  /** The notes of every thread, oldest first. A discard of a ghost leaves its notes here. */
  notes: Note[]
  /** The position in the log of the event being folded, counting from 1. */
  line: number
  /** What the marks are derived from: the changes in log order, the postponements in force, and when each link and each parent was made (#map-marks). */
  changes: Change[]
  postponed: Map<string, Postponement>
  /** The log position of each card's latest review, a confirm of its stale marks. */
  reviews: Map<string, number>
  /** The log position at which each live link was made. A link made again with a new reason keeps its position. */
  linkLines: Map<string, number>
  /** The log position at which each card got its current parent. */
  parentLines: Map<string, number>
}

export function emptyMap(): MapState {
  return {
    cards: new Map(),
    links: [],
    order: [],
    rank: new Map(),
    nextRank: 0,
    removed: new Map(),
    removals: [],
    outLinks: [],
    passedOver: 0,
    setAside: [],
    notes: [],
    line: 0,
    changes: [],
    postponed: new Map(),
    reviews: new Map(),
    linkLines: new Map(),
    parentLines: new Map(),
  }
}

/** A node with every word empty, for the fold rules to fill. */
export function newNode(id: string, fields: Partial<Card> = {}): Card {
  return {
    id,
    kind: 'card',
    title: '',
    why: '',
    body: '',
    status: 'open',
    who: null,
    parent: null,
    ghost: false,
    whyNot: '',
    url: '',
    finding: '',
    noBasis: '',
    unchallenged: '',
    kills: [],
    pending: null,
    pointer: null,
    ...fields,
  }
}

/** The two top cards of every map. A card added with no parent goes under the first one. */
export const ROOT_IDS = ['what', 'how'] as const
export const isRoot = (id: string) => (ROOT_IDS as readonly string[]).includes(id)

/** Puts a node last in the order of adds, and remembers its position for a restore. */
export function appendNode(state: MapState, id: string): void {
  state.rank.set(id, state.nextRank++)
  state.order.push(id)
}
