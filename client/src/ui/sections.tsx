import type { TileView } from '@werk/map'
import type { ReactNode } from 'react'
import { Button } from '../components/ui/button.tsx'
import { RollupPanel } from './counts.tsx'
import { cardPanels } from './panels.ts'
import { Tile } from './tile.tsx'

/** A heading with its count, then the tiles in as many columns as the width holds. */
function TileGrid({
  name,
  heading,
  tiles,
  ids,
  view,
}: {
  name: string
  heading: ReactNode
  tiles: TileView[]
  ids: ReadonlySet<string>
  view: string
}) {
  return (
    <section data-section={name} className="mt-4">
      <h2 className="mb-2 text-sm font-semibold">{heading}</h2>
      <div className="grid gap-2 [grid-template-columns:repeat(auto-fill,minmax(16rem,1fr))]">
        {tiles.map((tile) => (
          <Tile key={tile.id} tile={tile} ids={ids} view={view} />
        ))}
      </div>
    </section>
  )
}

const countOf = (tiles: TileView[]) => {
  const proposed = tiles.filter((tile) => tile.ghost).length
  return (
    <>
      <span className="text-muted-foreground">{tiles.length}</span>
      {proposed > 0 && <span className="ml-1.5 font-normal text-proposed">{proposed} proposed</span>}
    </>
  )
}

/** The message that the first-move button puts in the composer. The chat turn names the open card itself (#chat-open-card). */
export const FIRST_MOVE = 'Propose the first decisions under this card'

/** The panel of a top card with no sub-cards, in the place of the sub-cards section (#ui-card-page-empty). */
function EmptyPanel() {
  return (
    <section data-section="empty" className="mt-4 flex flex-col items-center gap-2 rounded-md border border-dashed p-8 text-center">
      <h2 className="text-sm font-semibold">Nothing under this card yet</h2>
      <p className="text-muted-foreground">Ask the agent to propose the first decisions, then accept the ones you want to keep.</p>
      <Button data-compose={FIRST_MOVE} className="mt-1">
        {FIRST_MOVE}
      </Button>
    </section>
  )
}

// The rollup bar and its labelled line sit under the body, before the sub-cards (#ui-counts).
cardPanels.register({ id: 'rollup', slot: 'section', order: 10, render: ({ card }) => <RollupPanel rollup={card.hero.rollup} /> })

// The sub-cards follow the hero, and the options of the card come after them (#ui-subcards).
cardPanels.register({
  id: 'subcards',
  slot: 'section',
  order: 30,
  render: ({ card, ids, view }) =>
    card.subcards.length > 0 && (
      <TileGrid name="subcards" heading={<>Sub-cards {countOf(card.subcards)}</>} tiles={card.subcards} ids={ids} view={view} />
    ),
})
// A top card is the only card with this panel: a deeper card with no children shows its detail alone.
cardPanels.register({
  id: 'empty',
  slot: 'section',
  order: 30,
  render: ({ card }) => card.hero.kind === 'card' && card.hero.depth === 0 && card.subcards.length === 0 && <EmptyPanel />,
})
cardPanels.register({
  id: 'options',
  slot: 'section',
  order: 40,
  render: ({ card, ids, view }) =>
    card.options.length > 0 && <TileGrid name="options" heading={<>Options {countOf(card.options)}</>} tiles={card.options} ids={ids} view={view} />,
})
