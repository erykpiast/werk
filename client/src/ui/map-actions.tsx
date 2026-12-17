import type { RemoveOffer } from '@werk/map'
import { Button } from '../components/ui/button.tsx'
import { cn } from '../lib/cn.ts'
import { cardPanels } from './panels.ts'

/** The ✓ of a card with a pending change or of a proposed card. A click asks the server to accept (#ui-accept-btn). A pending removal has a red one, because its accept takes the card out (#align-diff-look). */
export function AcceptButton({ id, removal = false }: { id: string; removal?: boolean }) {
  return (
    <Button
      variant="outline"
      size="icon"
      data-accept={id}
      aria-label={removal ? `Accept the removal of ${id}` : `Accept ${id}`}
      title={removal ? 'Accept: the card leaves the map' : 'Accept'}
      className={cn(removal ? 'border-stale bg-stale text-background hover:bg-stale/90' : 'border-proposed text-proposed hover:bg-proposed/10')}
    >
      ✓
    </Button>
  )
}

/** The ✕ in the corner of a real card or option. It opens the confirmation drawn inside the card (#ui-remove-btn). */
export function RemoveButton({ id }: { id: string }) {
  return (
    <Button variant="ghost" size="icon" data-remove-open={id} aria-label={`Remove ${id}`} title="Remove">
      ✕
    </Button>
  )
}

/** The one confirmation of a removal. A card with children offers both answers with their counts, and a card with no parent offers the subtree answer alone (#ui-remove-btn). */
export function RemoveConfirm({ id, offer }: { id: string; offer: RemoveOffer }) {
  const children = offer.children > 0
  return (
    <div data-confirm="remove" hidden className="mt-3 flex flex-col items-start gap-2 rounded-md border border-stale/40 bg-stale/10 p-3">
      <p>
        {children ? (
          <>
            <code>#{id}</code> has {offer.children} {offer.children === 1 ? 'child' : 'children'}. What goes?
          </>
        ) : (
          <>
            Remove <code>#{id}</code>? A restore brings it back.
          </>
        )}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" data-remove-do="subtree" data-id={id} className="border-stale text-stale hover:bg-stale/10">
          {children ? `Remove it with its whole subtree (${offer.cards} ${offer.cards === 1 ? 'card' : 'cards'})` : 'Remove'}
        </Button>
        {children && offer.parent && (
          <Button variant="outline" data-remove-do="reparent" data-id={id} className="border-stale text-stale hover:bg-stale/10">
            Remove only it, and move its {offer.children} {offer.children === 1 ? 'child' : 'children'} up to #{offer.parent.id}
          </Button>
        )}
        <Button variant="ghost" data-remove-cancel="">
          Cancel
        </Button>
      </div>
    </div>
  )
}

// A ✓ sits in the top right of a card with a pending change, and the ✕ beside it on a real card or option (#ui-page-writes).
cardPanels.register({
  id: 'accept',
  slot: 'action',
  order: 10,
  render: ({ card }) => card.hero.change && <AcceptButton id={card.hero.id} removal={card.hero.change.kind === 'removal'} />,
})
cardPanels.register({ id: 'remove', slot: 'action', order: 20, render: ({ card }) => card.hero.remove && <RemoveButton id={card.hero.id} /> })
cardPanels.register({
  id: 'remove-confirm',
  slot: 'inside',
  order: 10,
  render: ({ card }) => card.hero.remove && <RemoveConfirm id={card.hero.id} offer={card.hero.remove} />,
})
