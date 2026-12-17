import type { CardView } from '@werk/map'
import type { BuildOffer } from '@werk/wire'
import type { ReactNode } from 'react'

/** What a panel is drawn from: the open card, the ids that its text can link to, and the view whose address a link takes. */
export interface PanelContext {
  card: CardView
  ids: ReadonlySet<string>
  view: string
  /** What the Build control of the card offers, when the card is a decided card (#ui-build-button). */
  build?: BuildOffer | undefined
}

/** A part of the card page. An action sits in the top right corner of the hero, a part inside it is drawn in the hero box under its text, and a section follows the hero in its order. */
export interface CardPanel {
  id: string
  slot: 'action' | 'inside' | 'section'
  /** Lower comes first within the slot. */
  order: number
  /** Nothing when the panel has nothing to show for this card. */
  render(context: PanelContext): ReactNode
}

export interface PanelRegistry {
  register(panel: CardPanel): void
  /** The panels of a slot, in order. */
  panels(slot: CardPanel['slot']): CardPanel[]
}

/** A registry of card panels. A later part adds a panel here and the page needs no edit (#how-arch-registry). */
export function createPanelRegistry(): PanelRegistry {
  const all: CardPanel[] = []
  return {
    register(panel) {
      if (all.some((each) => each.id === panel.id)) throw new Error(`a card panel named ${panel.id} is already registered`)
      all.push(panel)
    },
    panels: (slot) => all.filter((panel) => panel.slot === slot).sort((a, b) => a.order - b.order),
  }
}

/** The panels of the card page. */
export const cardPanels = createPanelRegistry()
