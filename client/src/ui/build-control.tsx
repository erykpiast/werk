import { planAddress } from '@werk/headless'
import type { BuildOffer } from '@werk/wire'
import { Button } from '../components/ui/button.tsx'
import { cn } from '../lib/cn.ts'

/** The word on the control: Build for a subtree with no unfinished ticket, Resume while it has some (#ui-build-resume). There is no Restart. */
export const buildLabel = (offer: BuildOffer): string => (offer.action === 'resume' ? 'Resume' : 'Build')

/**
 * The Build or Resume control of a subtree. A map card and a plan card draw this one control from the same offer, so they show the same state and the same action.
 * A grey control stays visible, names what blocks it, and links to the plan card of a blocking run (#ui-build-button, #ui-build-resume).
 * `onPress` is the island's handler; the server-drawn map page has none, and its page handles the click by the attributes.
 */
export function BuildControl({ offer, onPress, busy, compact }: { offer: BuildOffer; onPress?: () => void; busy?: boolean; compact?: boolean }) {
  const grey = offer.reason !== null
  return (
    <div
      data-build-control={offer.subtree}
      data-action={offer.action}
      data-grey={grey ? '' : undefined}
      className={cn('flex min-w-0 items-center gap-2', !compact && 'flex-wrap')}
    >
      <Button
        data-build={offer.subtree}
        data-build-action={offer.action}
        disabled={grey || busy}
        title={offer.reason ?? (offer.action === 'resume' ? 'Continue the unfinished tickets' : 'Place the ticket folder and build it')}
        onClick={onPress}
      >
        {buildLabel(offer)}
      </Button>
      {offer.reason !== null && (
        <span data-text="build-reason" className={cn('min-w-0 text-sm text-muted-foreground', compact && 'truncate')}>
          {offer.reason}
          {offer.blockedBy && (
            <>
              {' '}
              <a data-link="blocking-plan" href={planAddress('board', offer.blockedBy.plan)} className="underline">
                plan card
              </a>
            </>
          )}
        </span>
      )}
    </div>
  )
}

/** The marker on a card whose plan runs: it links to the plan card (#ui-board-plan). */
export function PlanningMarker({ plan }: { plan: string }) {
  return (
    <a
      data-marker="planning"
      href={planAddress('board', plan)}
      title="A plan of this card runs: open its plan card"
      className="inline-flex items-center gap-1.5 rounded-sm border px-1.5 text-xs whitespace-nowrap"
    >
      <span aria-hidden="true" className="size-2 animate-pulse rounded-full bg-status-decided" />
      planning
    </a>
  )
}
