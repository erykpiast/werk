import type { IndexNode } from '@werk/map'
import { CardColumn } from './card-column.tsx'

/** A card's own page: the card at full width. */
export function CardPage({ node, ids, view }: { node: IndexNode; ids: ReadonlySet<string>; view: string }) {
  return (
    <div data-page="card" className="p-3">
      <CardColumn node={node} ids={ids} view={view} />
    </div>
  )
}
