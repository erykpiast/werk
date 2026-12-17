import {
  addressOf,
  type Chip,
  isLive,
  planAddress,
  planOfTicket,
  relations,
  stateLabel,
  summariseLog,
  ticketAddress,
  ticketStatus,
} from '@werk/headless'
import type { BoardView, Ticket, TicketDetail } from '@werk/wire'
import { type ReactNode, useEffect, useState } from 'react'
import { Button } from '../components/ui/button.tsx'
import { Input } from '../components/ui/input.tsx'
import { Popover } from '../components/ui/popover.tsx'
import { cn } from '../lib/cn.ts'
import { LiveDot } from './board-card.tsx'
import { PassPipeline, StatusLine } from './board-pipeline.tsx'

export interface DrawerActions {
  onClose?: () => void
  onOpen?: (id: string) => void
  /** The reason is never empty: the confirmation refuses an empty one before it calls. */
  onArchive?: (id: string, reason: string) => void
  onFoldRail?: () => void
  /** A click on the link to the ticket's plan card. */
  onOpenPlan?: (id: string) => void
  /** The log of a building ticket hides the rail and doubles its height, or goes back (#ui-board-drawer). */
  onWideLog?: () => void
}

const STATE_ROLE = {
  blocked: 'text-stale',
  ready: 'text-status-open',
  building: 'text-status-proto',
  merging: 'text-status-proto',
  done: 'text-status-decided',
  missing: 'text-muted-foreground',
} as const

const Heading = ({ children }: { children: ReactNode }) => <h3 className="mb-1 text-xs font-semibold text-muted-foreground uppercase">{children}</h3>

/** The confirmation of an archive: it asks for a reason, refuses an empty one, and says that an agent can restore the ticket (#ui-board-control). */
function ArchiveButton({ id, onArchive }: { id: string; onArchive: (id: string, reason: string) => void }) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [refused, setRefused] = useState(false)
  const close = () => {
    setOpen(false)
    setRefused(false)
  }
  return (
    <Popover
      open={open}
      onClose={close}
      className="w-64 p-2"
      trigger={
        <Button variant="outline" size="sm" data-action="archive" onClick={() => setOpen((now) => !now)}>
          Archive
        </Button>
      }
    >
      <form
        data-confirm="archive"
        className="flex flex-col gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          if (reason.trim() === '') return setRefused(true)
          onArchive(id, reason.trim())
          setReason('')
          close()
        }}
      >
        <p>Archive {id}? An agent can restore it.</p>
        <Input aria-label="Reason" placeholder="Why does it leave the board?" value={reason} onChange={(event) => setReason(event.target.value)} />
        {refused && (
          <p role="alert" className="text-stale">
            A reason is needed.
          </p>
        )}
        <Button type="submit" size="sm" data-action="confirm-archive">
          Archive it
        </Button>
      </form>
    </Popover>
  )
}

const ChipLink = ({ chip, onOpen }: { chip: Chip; onOpen?: (id: string) => void }) => (
  <a
    href={chip.state === 'missing' ? undefined : ticketAddress('board', chip.id)}
    data-chip={chip.id}
    data-state={chip.state}
    onClick={(event) => {
      if (!onOpen || chip.state === 'missing' || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      event.preventDefault()
      onOpen(chip.id)
    }}
    className="inline-flex items-center gap-1 rounded-md border bg-card px-1.5 py-0.5 text-xs"
  >
    <span className="font-mono">{chip.id}</span>
    <span className={STATE_ROLE[chip.state]}>{chip.state}</span>
  </a>
)

const Slot = ({ chips, onOpen }: { chips: Chip[]; onOpen?: (id: string) => void }) => (
  <div data-slot-chips="" className="flex min-w-12 flex-wrap items-center gap-1">
    {chips.length === 0 ? (
      <span className="rounded-md border border-dashed px-1.5 py-0.5 text-xs text-muted-foreground">none</span>
    ) : (
      chips.map((chip) => <ChipLink key={chip.id} chip={chip} onOpen={onOpen} />)
    )}
  </div>
)

function Rail({ board, ticket, detail, actions }: { board: BoardView; ticket: Ticket; detail: TicketDetail | undefined; actions: DrawerActions }) {
  const brief = detail?.brief
  const graph = relations(board, ticket)
  return (
    <div data-rail="open" className="flex w-72 shrink-0 flex-col gap-3 overflow-y-auto border-r p-3 text-sm">
      <Button variant="ghost" size="sm" data-action="fold-rail" aria-label="Fold the rail" className="self-end" onClick={actions.onFoldRail}>
        ‹
      </Button>
      <section data-rail-part="brief">
        <Heading>Brief</Heading>
        {brief === undefined || brief === null ? (
          <p className="text-muted-foreground">{detail === undefined ? 'Loading the brief…' : 'The ticket file is not on this machine.'}</p>
        ) : (
          <>
            <p className="whitespace-pre-wrap">{brief.whatToBuild}</p>
            <ul data-list="criteria" className="mt-2 list-disc pl-4">
              {brief.criteria.map((criterion) => (
                <li key={criterion}>{criterion}</li>
              ))}
            </ul>
          </>
        )}
      </section>
      <section data-rail-part="graph">
        <Heading>Blockers</Heading>
        <div className="flex flex-wrap items-center gap-1.5">
          <Slot chips={graph.blockedBy} onOpen={actions.onOpen} />
          <span aria-hidden="true">→</span>
          <span data-chip-self={ticket.id} className="rounded-md border border-ring px-1.5 py-0.5 font-mono text-xs">
            {ticket.id}
          </span>
          <span aria-hidden="true">→</span>
          <Slot chips={graph.blocks} onOpen={actions.onOpen} />
        </div>
      </section>
      {brief && (
        <>
          <section data-rail-part="cites">
            <Heading>Cited cards</Heading>
            <p className="flex flex-wrap gap-x-2">
              {brief.cites.length === 0 ? <span className="text-muted-foreground">none</span> : null}
              {brief.cites.map((id) => (
                <a key={id} href={addressOf('map', id)} className="font-mono text-xs underline">
                  {id}
                </a>
              ))}
            </p>
          </section>
          <section data-rail-part="touches">
            <Heading>Modules</Heading>
            <p>{brief.touches.length === 0 ? <span className="text-muted-foreground">none</span> : brief.touches.join(', ')}</p>
          </section>
          <section data-rail-part="checks">
            <Heading>Checks</Heading>
            <p className="font-mono text-xs">{brief.checks.map((check) => `make ${check}`).join(', ')}</p>
          </section>
        </>
      )}
    </div>
  )
}

function Decisions({ detail }: { detail: TicketDetail }) {
  const { started, cards, followed } = detail.decisions
  if (!started) return null
  return (
    <section data-section="decisions">
      <Heading>Decisions</Heading>
      {cards.length === 0 ? (
        <p data-text="no-new-card">No new card{followed.length > 0 && <>: its builds followed {followed.map((id) => `#${id}`).join(', ')}</>}</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {cards.map((card) => (
            <li key={card.id} data-decision={card.id} className="flex items-baseline gap-2">
              <span
                data-tag={card.state}
                className={cn('shrink-0 rounded-sm border px-1 text-xs', card.state === 'proposal' && 'border-proposed text-proposed')}
              >
                {card.state}
              </span>
              {card.state === 'gone' || card.state === 'recorded' ? (
                <span className="font-mono text-xs">{card.id}</span>
              ) : (
                <a href={addressOf('map', card.id)} className="font-mono text-xs underline">
                  {card.id}
                </a>
              )}
              <span className="min-w-0 break-words">{card.rule}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/**
 * A ticket's drawer under the board: a header with the id, the state chip and the controls over the full title, a left rail with the brief and the graph of its
 * blockers, and a wide pane with the status line, the live log of a building ticket and the decisions of its builds (#ui-board-drawer, #ui-board-ticket-view).
 */
export function BoardDrawer({
  board,
  ticket,
  detail,
  railFolded,
  logWide = false,
  actions,
}: {
  board: BoardView
  ticket: Ticket
  detail: TicketDetail | undefined
  railFolded: boolean
  logWide?: boolean
  actions: DrawerActions
}) {
  const live = isLive(board, ticket)
  const log = summariseLog(detail?.log ?? [])
  // The age on the status line comes from the clock of the browser, so it is read after the first draw and the draw of the server and of the browser agree.
  const [now, setNow] = useState(Number.NaN)
  useEffect(() => {
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(timer)
  }, [])
  const status = ticketStatus(board, ticket, detail, now)
  const wide = logWide && ticket.column === 'building'
  return (
    <section data-drawer={ticket.id} aria-label={`Ticket ${ticket.id}`} className="mx-3 mb-3 flex min-h-0 flex-1 flex-col rounded-md border bg-card">
      <header data-drawer-header="" className="flex flex-col gap-1 border-b p-3">
        <div data-row="controls" className="flex items-center gap-2">
          <span className="font-mono text-sm">{ticket.id}</span>
          <span
            data-chip-state={ticket.column}
            className={cn('inline-flex items-center gap-1 rounded-sm border px-1.5 text-xs', STATE_ROLE[ticket.column])}
          >
            {live && <LiveDot />}
            {stateLabel(ticket)}
          </span>
          <span className="ml-auto flex items-center gap-1.5">
            {planOfTicket(board, ticket) && (
              <a
                data-link="plan"
                href={planAddress('board', (planOfTicket(board, ticket) as { id: string }).id)}
                onClick={(event) => {
                  if (!actions.onOpenPlan) return
                  event.preventDefault()
                  actions.onOpenPlan((planOfTicket(board, ticket) as { id: string }).id)
                }}
                className="text-sm underline"
              >
                plan card
              </a>
            )}
            {actions.onArchive && !ticket.archived && ['ready', 'blocked', 'building'].includes(ticket.column) && (
              <ArchiveButton id={ticket.id} onArchive={actions.onArchive} />
            )}
            <Button variant="ghost" size="icon" aria-label="Close the drawer" data-action="close" onClick={actions.onClose}>
              ✕
            </Button>
          </span>
        </div>
        <h2 data-text="title" className="text-lg font-semibold break-words">
          {ticket.title}
        </h2>
        {ticket.archived && (
          <p data-archived="" className="text-xs text-muted-foreground">
            Archived by {ticket.archived.by}: {ticket.archived.reason}
          </p>
        )}
      </header>
      <div className="flex min-h-0 flex-1">
        {railFolded || wide ? (
          <div data-rail="folded" className="flex w-8 shrink-0 flex-col items-center border-r p-1">
            <Button variant="ghost" size="icon" data-action="unfold-rail" aria-label="Unfold the rail" onClick={actions.onFoldRail}>
              ›
            </Button>
          </div>
        ) : (
          <Rail board={board} ticket={ticket} detail={detail} actions={actions} />
        )}
        <div data-pane="wide" className="flex min-w-0 flex-1 flex-col gap-3 overflow-y-auto p-3 text-sm">
          <StatusLine status={status} />
          {ticket.column === 'building' && (
            <section data-section="log">
              <div className="mb-1 flex items-center justify-between">
                <Heading>Live log</Heading>
                {actions.onWideLog && (
                  <Button variant="ghost" size="sm" data-action="wide-log" aria-pressed={logWide} onClick={actions.onWideLog}>
                    {logWide ? 'Show the rail' : 'Hide the rail, taller log'}
                  </Button>
                )}
              </div>
              <ol
                data-log=""
                data-log-wide={logWide ? '' : undefined}
                className={cn(logWide ? 'h-80' : 'h-40', 'overflow-y-auto rounded-md border bg-muted/50 p-2 font-mono text-xs')}
              >
                {log.length === 0 && <li className="text-muted-foreground">No lines yet.</li>}
                {log.map((line, index) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: lines repeat, and the log only grows at its end.
                  <li key={index} className="break-words">
                    <span className="text-muted-foreground">{line.at}</span> {line.text}
                  </li>
                ))}
              </ol>
            </section>
          )}
          {detail && <PassPipeline key={ticket.id} builds={detail.builds} live={live} />}
          {detail && <Decisions detail={detail} />}
        </div>
      </div>
    </section>
  )
}
