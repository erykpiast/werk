import { cardCounts, isLive, isPlainClick, planAddress, planOfTicket, runHolds, ticketAddress } from '@werk/headless'
import type { BoardView, Ticket } from '@werk/wire'
import { Button } from '../components/ui/button.tsx'
import { cn } from '../lib/cn.ts'

/** The dot that says a builder session of the ticket runs now (#ui-board-ticket). */
export const LiveDot = () => (
  <span data-live-dot="" role="img" aria-label="a builder session runs" className="size-2 shrink-0 animate-pulse rounded-full bg-status-decided" />
)

export interface CardActions {
  onOpen?: (id: string) => void
  onTrigger?: (id: string) => void
  /** A click on the link to the ticket's plan card. */
  onOpenPlan?: (id: string) => void
}

/**
 * One ticket as a small card of two rows: the live dot, the id and the icons, then the title cut at two lines with its full text on hover (#ui-board-ticket).
 * A click opens the drawer, and a ready ticket can be dragged when the board has handlers.
 */
export function BoardCard({ board, ticket, actions, drag }: { board: BoardView; ticket: Ticket; actions: CardActions; drag: boolean }) {
  const counts = cardCounts(board, ticket)
  const href = ticketAddress('board', ticket.id)
  const plan = planOfTicket(board, ticket)
  const canTrigger = actions.onTrigger !== undefined && ticket.column === 'ready' && !ticket.archived && runHolds(board, ticket) !== undefined
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the id and the title inside are links, which the keyboard reaches; the click on the card opens the same address.
    // biome-ignore lint/a11y/noStaticElementInteractions: the card is a drag source and a click target; its links are the keyboard's way in.
    <div
      data-ticket={ticket.id}
      data-column={ticket.column}
      data-archived={ticket.archived ? '' : undefined}
      draggable={drag && ticket.column === 'ready' && !ticket.archived}
      onDragStart={(event) => event.dataTransfer.setData('text/plain', ticket.id)}
      onClick={(event) => {
        if (
          !actions.onOpen ||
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
        actions.onOpen(ticket.id)
      }}
      className={cn('flex min-w-0 cursor-pointer flex-col gap-1 rounded-md border bg-card p-2 hover:border-ring', ticket.archived && 'opacity-60')}
    >
      <div data-row="id" className="flex min-w-0 items-center gap-1.5 text-xs">
        {isLive(board, ticket) && <LiveDot />}
        <a href={href} className="min-w-0 truncate font-mono">
          {ticket.id}
        </a>
        {ticket.archived && (
          <span data-tag="archived" className="shrink-0 rounded-sm border px-1 text-muted-foreground">
            archived
          </span>
        )}
        <span className="ml-auto flex shrink-0 items-center gap-1.5 text-muted-foreground">
          {plan && (
            <a
              data-link="plan"
              href={planAddress('board', plan.id)}
              title="Its plan card"
              onClick={(event) => {
                if (!actions.onOpenPlan) return
                event.preventDefault()
                event.stopPropagation()
                actions.onOpenPlan(plan.id)
              }}
              className="underline"
            >
              plan
            </a>
          )}
          {counts.retries > 0 && (
            <span data-count="retries" title={`${counts.retries} failed passes`}>
              ↻{counts.retries}
            </span>
          )}
          {counts.blocked > 0 && (
            <span data-count="blocked" title={`${counts.blocked} open blockers`}>
              ⏳{counts.blocked}
            </span>
          )}
          {canTrigger && (
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Build ${ticket.id} now`}
              title="Build it now"
              data-trigger={ticket.id}
              className="size-5"
              onClick={(event) => {
                event.stopPropagation()
                actions.onTrigger?.(ticket.id)
              }}
            >
              ▶
            </Button>
          )}
        </span>
      </div>
      <a href={href} data-text="title" title={ticket.title} className="line-clamp-2 text-sm break-words">
        {ticket.title}
      </a>
    </div>
  )
}
