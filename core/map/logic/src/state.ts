export type CardStatus = 'open' | 'decided'

export interface Card {
  id: string
  kind: 'card'
  title: string
  why: string
  body: string
  status: CardStatus
  parent: string | null
}

export interface MapState {
  cards: Map<string, Card>
  /** Card ids in the order the log added them. */
  order: string[]
  /** How many log lines no rule folded. The fold passes over them and keeps them in the log. */
  passedOver: number
}

export function emptyMap(): MapState {
  return { cards: new Map(), order: [], passedOver: 0 }
}
