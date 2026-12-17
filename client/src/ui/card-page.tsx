import type { CardView } from '@werk/map'
import { Hero } from './hero.tsx'
import { cardPanels, type PanelContext } from './panels.ts'
import './kill-rows.tsx'
import './map-actions.tsx'
import './link-sections.tsx'
import './sections.tsx'

/** A card's own page: the hero, then the sections that the panel registry holds, in order (#ui-card-page). */
export function CardPage({ card, view }: { card: CardView; view: string }) {
  const context: PanelContext = { card, ids: new Set(card.ids), view }
  return (
    <div data-page="card" className="p-3">
      <Hero context={context} />
      {cardPanels.panels('section').map((panel) => (
        <div key={panel.id} data-panel={panel.id} className="contents">
          {panel.render(context)}
        </div>
      ))}
    </div>
  )
}
