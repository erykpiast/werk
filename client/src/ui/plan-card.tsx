import { addressOf, canStop, gateLine, isPlainClick, planAddress, type PlanCard, type PlanState } from '@werk/headless'
import type { BuildOffer } from '@werk/wire'
import { useState } from 'react'
import { Button } from '../components/ui/button.tsx'
import { cn } from '../lib/cn.ts'
import { BuildControl } from './build-control.tsx'

export interface PlanActions {
  onOpenPlan?: (id: string) => void
  /** The confirmed stop. The answer is the reason that the core refused it with, or undefined when it stopped (#ui-board-stop-confirm). */
  onStopPlan?: (id: string) => Promise<string | undefined>
  /** The press of Build or Resume on the card's control. */
  onBuildPlan?: (subtree: string, action: BuildOffer['action']) => void
}

const STATE_LABEL: Record<PlanState, string> = {
  creating: 'creating',
  building: 'building',
  'final-check': 'final check',
  done: 'done',
  stopped: 'stopped',
}
const STATE_ROLE: Record<PlanState, string> = {
  creating: 'text-status-proto',
  building: 'text-status-proto',
  'final-check': 'text-status-proto',
  done: 'text-status-decided',
  stopped: 'text-stale',
}

/** The confirmation of a stop, drawn inside the card. Only Stop sends it; Keep running closes it and changes nothing (#ui-board-stop-confirm). */
function StopConfirm({ subtree, error, onStop, onKeep }: { subtree: string; error: string | undefined; onStop: () => void; onKeep: () => void }) {
  return (
    <div data-confirm="stop" className="flex min-w-0 flex-col gap-1">
      <p className="line-clamp-2 text-xs">
        Stop {subtree}? The whole plan and run process of {subtree} ends, and the tickets stay on the board.
      </p>
      {error && (
        <p role="alert" data-text="stop-refused" className="truncate text-xs text-stale">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button size="sm" variant="outline" data-action="confirm-stop" className="border-stale text-stale hover:bg-stale/10" onClick={onStop}>
          Stop
        </Button>
        <Button size="sm" variant="ghost" data-action="keep-running" onClick={onKeep}>
          Keep running
        </Button>
      </div>
    </div>
  )
}

/**
 * The plan card of one subtree: at most four lines. The first names and links the subtree, shows the state and holds the stop; the second shows the running step or the
 * ticket count; the third shows the gate, the digest and the Build or Resume control that the map card shows too; the fourth says why a plan stopped (#ui-board-plan).
 */
export function PlanCardView({ card, offer, actions }: { card: PlanCard; offer: BuildOffer | undefined; actions: PlanActions }) {
  const { plan } = card
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState<string | undefined>()
  const [busy, setBusy] = useState(false)
  const gate = gateLine(card)
  const stoppable = canStop(card) && actions.onStopPlan !== undefined
  const stop = async () => {
    setBusy(true)
    const refused = await actions.onStopPlan?.(plan.id)
    setBusy(false)
    if (refused === undefined) {
      setConfirming(false)
      setError(undefined)
    } else setError(refused)
  }
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the card's title link opens the same drawer from the keyboard.
    <article
      id={plan.id}
      data-plan-card={plan.id}
      data-state={card.state}
      data-live={card.live ? '' : undefined}
      onClick={(event) => {
        if (!actions.onOpenPlan || (event.target as Element).closest('button, a, [data-confirm]')) return
        actions.onOpenPlan(plan.id)
      }}
      className="flex max-h-28 min-w-0 cursor-pointer flex-col gap-0.5 overflow-hidden rounded-md border bg-card px-3 py-2 text-sm hover:border-ring"
    >
      <div data-row="head" className="flex min-w-0 items-center gap-2">
        <a data-link="subtree" href={addressOf('map', plan.subtree)} className="min-w-0 truncate font-mono">
          {plan.subtree}
        </a>
        <span
          data-chip-state={card.state}
          className={cn('inline-flex shrink-0 items-center gap-1 rounded-sm border px-1.5 text-xs', STATE_ROLE[card.state])}
        >
          {card.live && <span aria-hidden="true" className="size-2 animate-pulse rounded-full bg-status-proto" />}
          {STATE_LABEL[card.state]}
        </span>
        <a
          data-link="plan"
          href={planAddress('board', plan.id)}
          onClick={(event) => {
            if (
              !actions.onOpenPlan ||
              !isPlainClick({
                button: event.button,
                metaKey: event.metaKey,
                ctrlKey: event.ctrlKey,
                shiftKey: event.shiftKey,
                altKey: event.altKey,
                defaultPrevented: event.defaultPrevented,
              })
            )
              return
            event.preventDefault()
            actions.onOpenPlan(plan.id)
          }}
          className="ml-auto shrink-0 text-xs text-muted-foreground underline"
        >
          details
        </a>
        {stoppable && !confirming && (
          <Button size="sm" variant="outline" data-action="stop" onClick={() => setConfirming(true)}>
            Stop…
          </Button>
        )}
      </div>
      {confirming ? (
        <StopConfirm
          subtree={plan.subtree}
          error={error}
          onStop={() => void (busy || stop())}
          onKeep={() => {
            setConfirming(false)
            setError(undefined)
          }}
        />
      ) : (
        <>
          <p data-text="detail" className="truncate text-xs">
            {card.detail}
          </p>
          <div data-row="gate" className="flex min-w-0 items-center gap-2 text-xs">
            {gate && (
              <span data-text="gate" className="min-w-0 truncate">
                {gate}
              </span>
            )}
            {card.run?.digest && (
              <a data-link="digest" href={planAddress('board', plan.id)} className="shrink-0 underline">
                digest
              </a>
            )}
            {offer && (
              <span className="ml-auto min-w-0">
                <BuildControl
                  compact
                  offer={offer}
                  {...(actions.onBuildPlan ? { onPress: () => actions.onBuildPlan?.(offer.subtree, offer.action) } : {})}
                />
              </span>
            )}
          </div>
          {card.reason && (
            <p data-text="reason" className="truncate text-xs text-stale">
              stopped: {card.reason}
            </p>
          )}
        </>
      )}
    </article>
  )
}

/** The row of plan cards above the columns. It draws nothing while no plan exists (#ui-board-plan). */
export function PlanRow({ cards, offers, actions }: { cards: PlanCard[]; offers: Record<string, BuildOffer>; actions: PlanActions }) {
  if (cards.length === 0) return null
  return (
    <div data-board="plans" className="grid auto-cols-[minmax(260px,1fr)] grid-flow-col gap-3 overflow-x-auto px-3 pt-3">
      {cards.map((card) => (
        <PlanCardView key={card.plan.id} card={card} offer={offers[card.plan.subtree]} actions={actions} />
      ))}
    </div>
  )
}
