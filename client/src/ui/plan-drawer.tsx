import { addressOf, planLog, summariseLog, ticketAddress, type PlanCard } from '@werk/headless'
import type { PlanDetail } from '@werk/wire'
import type { ReactNode } from 'react'
import { Button } from '../components/ui/button.tsx'

const Heading = ({ children }: { children: ReactNode }) => <h3 className="mb-1 text-xs font-semibold text-muted-foreground uppercase">{children}</h3>

/**
 * The drawer of a plan card: the plan's own log, the live log of the final held-out run, the tickets and how the plan ended, with the digest of its run (#ui-board-plan).
 * The writers' logs are not here: v0 has no plan stage, so no writer runs.
 */
export function PlanDrawer({ card, detail, onClose }: { card: PlanCard; detail: PlanDetail | undefined; onClose?: () => void }) {
  const { plan } = card
  const final = summariseLog(detail?.finalLog ?? [])
  return (
    <section data-plan-drawer={plan.id} aria-label={`Plan ${plan.id}`} className="mx-3 mb-3 flex min-h-0 flex-1 flex-col rounded-md border bg-card">
      <header className="flex items-center gap-2 border-b p-3">
        <span className="font-mono text-sm">{plan.id}</span>
        <a href={addressOf('map', plan.subtree)} className="text-sm underline">
          {plan.subtree}
        </a>
        <span data-chip-state={card.state} className="rounded-sm border px-1.5 text-xs">
          {card.state}
        </span>
        <Button variant="ghost" size="icon" aria-label="Close the drawer" data-action="close" className="ml-auto" onClick={onClose}>
          ✕
        </Button>
      </header>
      <div className="flex min-w-0 flex-1 flex-col gap-3 overflow-y-auto p-3 text-sm">
        <section data-section="plan-log">
          <Heading>Plan log</Heading>
          <ol data-log="plan" className="rounded-md border bg-muted/50 p-2 font-mono text-xs">
            {planLog(plan).map((line) => (
              <li key={`${line.at}${line.text}`} className="break-words">
                <span className="text-muted-foreground">{line.at}</span> {line.text}
              </li>
            ))}
          </ol>
        </section>
        <section data-section="final-log">
          <Heading>Final held-out run</Heading>
          <ol data-log="final" className="h-32 overflow-y-auto rounded-md border bg-muted/50 p-2 font-mono text-xs">
            {final.length === 0 && <li className="text-muted-foreground">No lines yet.</li>}
            {final.map((line, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: lines repeat, and the log only grows at its end.
              <li key={index} className="break-words">
                <span className="text-muted-foreground">{line.at}</span> {line.text}
              </li>
            ))}
          </ol>
        </section>
        <section data-section="tickets">
          <Heading>Tickets</Heading>
          {card.tickets.length === 0 ? (
            <p className="text-muted-foreground">No ticket was placed.</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {card.tickets.map((ticket) => (
                <li key={ticket.id} data-plan-ticket={ticket.id} className="flex min-w-0 gap-2">
                  <a href={ticketAddress('board', ticket.id)} className="shrink-0 font-mono underline">
                    {ticket.id}
                  </a>
                  <span className="min-w-0 truncate">{ticket.title}</span>
                  <span className="ml-auto shrink-0 text-muted-foreground">{ticket.column}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section data-section="end">
          <Heading>End</Heading>
          <p data-text="end">
            {plan.endedAt
              ? `${plan.result}: ${plan.reason ?? ''}`
              : card.state === 'stopped'
                ? `stopped: ${card.reason ?? ''}`
                : 'The plan has not ended.'}
          </p>
        </section>
        {detail?.digest && (
          <section data-section="digest">
            <Heading>Digest</Heading>
            <pre data-text="digest" className="overflow-x-auto rounded-md border bg-muted/50 p-2 font-mono text-xs whitespace-pre-wrap">
              {detail.digest}
            </pre>
          </section>
        )}
      </div>
    </section>
  )
}
