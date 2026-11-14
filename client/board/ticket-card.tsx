// One ticket as a small card of a board column: two rows at one fixed size. The first row holds the live dot
// and the id, then on the right the icons; the second row is the title on at most two lines. See #ui-board-ticket.
import { useState } from "react";
import type { BoardViewTicket } from "../../server/board/view";
import type { WriteResult } from "../card-actions";
import { Button } from "../ui/button";

export type TicketCardProps = {
  ticket: BoardViewTicket;
  selected: boolean;
  /** Opens the ticket's drawer. Without it the card is not a control. */
  onOpen?: () => void;
  /** Opens another ticket's drawer, for the held-out badges. */
  onJump?: (id: string) => void;
  /** Selects the plan card of the ticket's plan. Without it the plan icon is not drawn. */
  onSelectPlan?: (planId: string) => void;
  /** Triggers the ticket. Given only for a ready ticket inside a run in progress. */
  trigger?: (id: string) => Promise<WriteResult>;
};

/** The hover text: the full title, then why the ticket is blocked, or that it is archived. */
export function hoverText(ticket: BoardViewTicket): string {
  const notes = [
    ticket.archived ? "archived" : "",
    ticket.archived ? (ticket.archiveNote ?? "") : "",
    ticket.column === "blocked" ? ticket.reason : "",
  ].filter((note) => note !== "");
  return [ticket.title, ...notes].join("\n");
}

const ICON =
  "relative z-10 inline-flex h-5 min-w-5 shrink-0 items-center justify-center gap-0.5 rounded px-1 text-[11px] leading-none text-muted outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring";

export function TicketCard({
  ticket,
  selected,
  onOpen,
  onJump,
  onSelectPlan,
  trigger,
}: TicketCardProps) {
  const [triggerError, setTriggerError] = useState<string | undefined>();
  const hover = hoverText(ticket);
  const doTrigger = async () => {
    if (!trigger) return;
    const done = await trigger(ticket.id);
    setTriggerError(done.ok ? undefined : done.error);
  };
  return (
    <li
      data-ticket={ticket.id}
      data-running={ticket.running ? "true" : "false"}
      title={hover}
      className={`relative grid h-[4.25rem] min-w-0 content-start gap-0.5 overflow-hidden rounded-md border bg-surface p-1.5 text-fg ${
        selected ? "border-ring ring-1 ring-ring" : "border-border"
      }`}
    >
      <button
        type="button"
        data-part="ticket-open"
        aria-pressed={selected}
        aria-label={`Open ${ticket.id}`}
        disabled={onOpen === undefined}
        onClick={onOpen}
        className="absolute inset-0 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      <div className="pointer-events-none flex h-5 min-w-0 items-center gap-1">
        {ticket.running ? (
          <span
            data-part="pulse"
            role="img"
            aria-label="Building now"
            className="size-2 shrink-0 animate-pulse rounded-full bg-pulse motion-reduce:animate-none"
          />
        ) : null}
        <span
          data-part="ticket-id"
          title={ticket.id}
          className="min-w-0 flex-1 truncate text-xs text-muted"
        >
          {ticket.id}
        </span>
        <span className="pointer-events-auto flex shrink-0 items-center gap-0.5">
          {ticket.archived ? (
            <span
              data-part="ticket-archived"
              role="img"
              aria-label="Archived"
              title="Archived"
              className="inline-flex h-5 min-w-5 items-center justify-center text-muted"
            >
              <svg
                viewBox="0 0 16 16"
                className="size-3"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                aria-hidden="true"
              >
                <rect x="1.75" y="2.5" width="12.5" height="3" rx="0.5" />
                <path d="M3 5.5v7.5h10V5.5M6.5 8.5h3" />
              </svg>
            </span>
          ) : null}
          {ticket.retries > 0 ? (
            <span
              data-part="ticket-retries"
              role="img"
              aria-label={`${ticket.retries} counted failed passes`}
              title={`${ticket.retries} counted failed ${ticket.retries === 1 ? "pass" : "passes"}`}
              className={ICON}
            >
              ↻{ticket.retries}
            </span>
          ) : null}
          {ticket.blockers > 0 ? (
            <span
              data-part="ticket-blockers"
              role="img"
              aria-label={`${ticket.blockers} unfinished blockers`}
              title={`${ticket.blockers} unfinished ${ticket.blockers === 1 ? "blocker" : "blockers"}`}
              className={ICON}
            >
              ⛔{ticket.blockers}
            </span>
          ) : null}
          {ticket.heldOut ? (
            <HeldOutMarks ticket={ticket} heldOut={ticket.heldOut} onJump={onJump} />
          ) : null}
          {ticket.plan !== undefined && onSelectPlan ? (
            <button
              type="button"
              data-part="ticket-plan"
              data-plan={ticket.plan}
              aria-label="Show the plan card"
              title={`Plan ${ticket.plan}`}
              onClick={() => ticket.plan !== undefined && onSelectPlan(ticket.plan)}
              className={ICON}
            >
              ☰
            </button>
          ) : null}
          {trigger ? (
            <Button
              data-part="ticket-trigger"
              variant="ghost"
              aria-label="Build this ticket now"
              title={triggerError ?? "Build this ticket now"}
              onClick={doTrigger}
              className={`${ICON} h-5 min-w-5 px-1 text-[11px] ${triggerError ? "text-mark-stale" : ""}`}
            >
              ▶
            </Button>
          ) : null}
        </span>
      </div>
      <span
        data-part="ticket-title"
        title={ticket.title}
        className="pointer-events-none line-clamp-2 min-w-0 break-words text-[13px] leading-4"
      >
        {ticket.title}
      </span>
    </li>
  );
}

/** A red mark for red held-out steps and a grey one for steps not run. The red one links to the follow-up. */
function HeldOutMarks({
  ticket,
  heldOut,
  onJump,
}: {
  ticket: BoardViewTicket;
  heldOut: NonNullable<BoardViewTicket["heldOut"]>;
  onJump?: (id: string) => void;
}) {
  const target = heldOut.followUp ?? ticket.id;
  const mark = (part: string, count: number, label: string, glyph: string, colour: string) => (
    <button
      type="button"
      data-part={part}
      data-target={target}
      disabled={onJump === undefined}
      aria-label={`${count} ${label}`}
      title={`${count} ${label}: ${target}`}
      onClick={() => onJump?.(target)}
      className={`${ICON} ${colour}`}
    >
      {glyph}
      {count}
    </button>
  );
  return (
    <>
      {heldOut.red > 0
        ? mark("held-out-red", heldOut.red, "held-out red", "✗", "text-mark-stale")
        : null}
      {heldOut.notRun > 0
        ? mark("held-out-not-run", heldOut.notRun, "held-out not run", "○", "text-muted")
        : null}
    </>
  );
}
