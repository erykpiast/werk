import type { CardStatus, LinkType, NodeKind, Pointer, Who } from './state.ts'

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
