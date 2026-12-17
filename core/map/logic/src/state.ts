export const NODE_KINDS = ['card', 'option', 'source'] as const
export const LINK_TYPES = ['refines', 'depends_on', 'supported_by', 'alternative_to'] as const
export const WHO = ['you', 'me', 'prototype'] as const

export type NodeKind = (typeof NODE_KINDS)[number]
export type LinkType = (typeof LINK_TYPES)[number]
export type Who = (typeof WHO)[number]
export type CardStatus = 'open' | 'proto' | 'decided'

/** A value of an event field is one of a fixed list. */
export const oneOf = <T extends string>(list: readonly T[], value: unknown): value is T =>
  typeof value === 'string' && (list as readonly string[]).includes(value)

/** A node of the map: a card, or an option or a source that sits beside the cards. */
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
}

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

export interface MapState {
  cards: Map<string, Card>
  links: Link[]
  /** Node ids in the order the log added them. */
  order: string[]
  /** How many log lines have an event type that no rule folds. The fold passes over them and keeps them in the log. */
  passedOver: number
  setAside: SetAside[]
}

export function emptyMap(): MapState {
  return { cards: new Map(), links: [], order: [], passedOver: 0, setAside: [] }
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
    ...fields,
  }
}

/** The two top cards of every map. A card added with no parent goes under the first one. */
export const ROOT_IDS = ['what', 'how'] as const
export const isRoot = (id: string) => (ROOT_IDS as readonly string[]).includes(id)
