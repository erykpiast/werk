import type { Op } from './ops.ts'
import type { ReasonChange, CardStatus, KillForm, KillReason, KillState, LinkType, NodeKind, Pointer, Who } from './state.ts'

/** One line of the log. Every event type starts with its feature's name, as in `map:root-added`. */
export interface LogEvent {
  type: string
  at: string
  actor: string
  /** The session tag of the pipeline agent that made the call, when there is one. */
  session?: string
  [field: string]: unknown
}

export interface RootAdded extends LogEvent {
  type: 'map:root-added'
  id: string
  title: string
  /** A map made by hand may give a top card its reason. */
  why?: string
}

/** Every node enters the map as a ghost. */
export interface NodeAdded extends LogEvent {
  type: 'map:node-added'
  id: string
  kind: NodeKind
  title: string
  why: string
  body: string
  status: CardStatus
  who: Who | null
  parent: string | null
  whyNot: string
  url: string
  finding: string
  noBasis: string
  unchallenged: string
  obligation: string
}

/** The one event that makes an excerpt: the words, the pointer and the citing card's link, as one change (#map-excerpt-frozen). */
export interface ExcerptQuoted extends LogEvent {
  type: 'map:excerpt-quoted'
  id: string
  /** The card that cites the excerpt. */
  cite: string
  text: string
  pointer: Pointer
}

export interface Linked extends LogEvent {
  type: 'map:linked'
  from: string
  to: string
  link: LinkType
  why: string
}

export interface Unlinked extends LogEvent {
  type: 'map:unlinked'
  from: string
  to: string
  link: LinkType
}

export interface Moved extends LogEvent {
  type: 'map:moved'
  id: string
  parent: string
}

export interface Retitled extends LogEvent {
  type: 'map:retitled'
  id: string
  title: string
}

/** A change of the body or the why, or of who decides or a waiver: never both in one event. */
export interface Edited extends LogEvent {
  type: 'map:edited'
  id: string
  body?: string
  why?: string
  who?: Who
  noBasis?: string
  unchallenged?: string
}

/** A card moves to open, proto or decided. A move to decided passes the decide check first. */
export interface StatusSet extends LogEvent {
  type: 'map:status-set'
  id: string
  status: CardStatus
}

export const REOPEN_REASONS = ['postponed', 'invalidated', 'rejected'] as const
export type ReopenReason = (typeof REOPEN_REASONS)[number]

/** A decided or postponed card is open again, for a reason (#map-reopen). */
export interface Reopened extends LogEvent {
  type: 'map:reopened'
  id: string
  reason: ReopenReason
  why: string
}

/** A review of a stale card ends in a confirm that names every link it read (#map-review-confirm). */
export interface Rederived extends LogEvent {
  type: 'map:rederived'
  id: string
  confirm: string[]
}

/** One kill criterion, added to the end of the card's list. A field the form does not use is empty. */
export interface KillAdded extends LogEvent {
  type: 'map:kill-added'
  id: string
  form: KillForm
  source: string
  metric: string
  threshold: string
  window: string
  minSample: number
  text: string
  reason: KillReason | ''
  reviewDate: string
  fallback: string
}

/** Every kill criterion of the card is dropped. */
export interface KillCleared extends LogEvent {
  type: 'map:kill-cleared'
  id: string
}

/** The state of one kill criterion, named by its position counting from 1. */
export interface KillStateSet extends LogEvent {
  type: 'map:kill-state-set'
  id: string
  n: number
  state: KillState
  detail: string
}

export interface Accepted extends LogEvent {
  type: 'map:accepted'
  id: string
}

export interface Discarded extends LogEvent {
  type: 'map:discarded'
  id: string
}

/** A note on the thread of a node. The thread belongs to the id, so a note outlives a discard of the ghost. */
export interface Noted extends LogEvent {
  type: 'map:noted'
  id: string
  text: string
}

/**
 * An agent proposes a change to the words, to who decides or to a link reason of a real card. The accept commits it.
 * The ops describe the new body as edits on the blocks of the old one (#map-proposal).
 */
export interface Proposed extends LogEvent {
  type: 'map:proposed'
  id: string
  title?: string
  why?: string
  ops?: Op[]
  who?: Who
  noBasis?: string
  unchallenged?: string
  reasons?: ReasonChange[]
}

/** A discard drops a pending change of words, and the card keeps its words. */
export interface ProposalDiscarded extends LogEvent {
  type: 'map:proposal-discarded'
  id: string
}

/** An agent proposes the removal of a real card. The card stays until the person accepts. */
export interface RemovalProposed extends LogEvent {
  type: 'map:removal-proposed'
  id: string
  reparent: boolean
}

/** A discard drops a pending removal, and the card stays. */
export interface RemovalDiscarded extends LogEvent {
  type: 'map:removal-discarded'
  id: string
}

/** A removal takes the node out, with what the fold works out that it takes. The event names only the node. */
export interface Removed extends LogEvent {
  type: 'map:removed'
  id: string
  reparent: boolean
}

/** A restore undoes the one removal that named the node. */
export interface Restored extends LogEvent {
  type: 'map:restored'
  id: string
}

/** An event before the core stamps it with the time and the actor. */
export interface NewEvent {
  type: string
  [field: string]: unknown
}

/** What a write does: the events to append, and the lines to print for the one who called. */
export interface Plan {
  events: NewEvent[]
  lines: string[]
}
