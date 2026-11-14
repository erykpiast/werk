// The board view: one column per ticket state, each ticket as a small card, and a pulse on a
// building ticket whose session runs. See #ui-board-columns and #pipe-builder-running.
// The page reads the board on load and again on each signal; it never patches from a signal.
import { useEffect, useRef, useState } from "react";
import type { TicketDetail } from "../../server/board/ticket-detail";
import type { BoardView, BoardViewTicket } from "../../server/board/view";
import type { WriteResult } from "../card-actions";
import { Alert } from "../ui/alert";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Skeleton } from "../ui/skeleton";
import { Drawer } from "./drawer";
import { runLine, type Send, SubtreeRunControls } from "./subtree-run";

export type BoardProps = {
  /** Reads the board from the server. */
  load: () => Promise<BoardView>;
  /** Changes each time the board log grew or the channel reconnected; each change reads again. */
  tick: number;
  /** Reads one ticket for its drawer. Without it a ticket does not open. */
  loadTicket?: (id: string) => Promise<TicketDetail>;
  /** Archives a ticket with the server's token. Without it the drawer has no Archive button. */
  archive?: (id: string) => Promise<WriteResult>;
  /** Sends a write with the server's token: Resume and Restart. Without it the board line has no controls. */
  send?: Send;
  /** The browser store of the drawer's two layout choices. */
  storage?: Pick<Storage, "getItem" | "setItem">;
  /** How often a building ticket's drawer reads again, in milliseconds. */
  pollMs?: number;
};

type Read = { state: "loading" } | { state: "failed" } | { state: "ok"; view: BoardView };

export function Board({ load, tick, loadTicket, archive, send, storage, pollMs }: BoardProps) {
  const [read, setRead] = useState<Read>({ state: "loading" });
  const [again, setAgain] = useState(0);
  const newest = useRef(0);
  const latest = useRef(load);
  latest.current = load;

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new tick or a retry reads again
  useEffect(() => {
    const mine = ++newest.current;
    latest.current().then(
      (view) => {
        if (mine === newest.current) setRead({ state: "ok", view });
      },
      () => {
        if (mine === newest.current) setRead({ state: "failed" });
      },
    );
  }, [tick, again]);

  if (read.state === "loading") return <BoardLoading />;
  if (read.state === "failed") {
    return (
      <Alert data-part="board-failed">
        <p>The board could not be read. This page reads it again when the board changes.</p>
        <div>
          <Button size="sm" onClick={() => setAgain((n) => n + 1)}>
            Read again
          </Button>
        </div>
      </Alert>
    );
  }
  return (
    <Columns
      view={read.view}
      tick={tick}
      loadTicket={loadTicket}
      archive={archive}
      send={send}
      storage={storage ?? window.localStorage}
      pollMs={pollMs}
    />
  );
}

type ColumnsProps = Pick<BoardProps, "loadTicket" | "archive" | "send" | "pollMs" | "tick"> & {
  view: BoardView;
  storage: NonNullable<BoardProps["storage"]>;
};

function Columns({ view, tick, loadTicket, archive, send, storage, pollMs }: ColumnsProps) {
  const [openId, setOpenId] = useState<string | undefined>();
  const [digestRun, setDigestRun] = useState<string | undefined>();
  const lines = view.subtrees;
  const digest = lines.find((line) => line.digest?.run === digestRun)?.digest;
  // A ticket that left the board, planned away, closes its drawer; an archived one stays until a restore.
  const open = view.tickets.find((ticket) => ticket.id === openId);
  return (
    <div className="grid gap-3">
      {view.tickets.length === 0 ? (
        <p data-part="board-empty" className="text-muted">
          No tickets are on the board yet. A plan puts its tickets here.
        </p>
      ) : null}
      {lines.length === 0 ? null : (
        <section data-part="subtree-lines" aria-label="Subtrees" className="grid gap-1">
          {lines.map((line) => (
            <div
              key={line.subtree}
              data-subtree-line={line.subtree}
              className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-border px-2 py-1"
            >
              <span title={line.subtree} className="min-w-0 truncate text-sm font-medium">
                {line.subtree}
              </span>
              {line.unfinished > 0 && send ? (
                <SubtreeRunControls
                  state={line}
                  send={send}
                  where="board"
                  onOpenDigest={setDigestRun}
                />
              ) : (
                <span data-part="run-state" className="text-sm text-muted">
                  {line.unfinished > 0 ? runLine(line) : "No unfinished tickets."}
                </span>
              )}
            </div>
          ))}
        </section>
      )}
      {digest === undefined ? null : (
        <section data-part="digest" aria-label="Run digest" className="grid gap-1 text-sm">
          {digest.sections.map((section) => (
            <div key={section.title}>
              <h3 className="m-0 font-medium">{section.title}</h3>
              <ul className="m-0 pl-4">
                {section.lines.map((text) => (
                  <li key={text} className="break-words">
                    {text}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      )}
      <section
        data-view="board"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a sideways scroll area must take focus for the keyboard
        tabIndex={0}
        aria-label="Ticket board"
        className={`flex items-start gap-3 overflow-x-auto ${open ? "" : "pb-2"}`}
      >
        {view.columns.map((column) => {
          const tickets = view.tickets.filter((ticket) => ticket.column === column);
          return (
            <section
              key={column}
              data-column={column}
              aria-label={column}
              className="min-w-[200px] flex-1 basis-0 rounded-md bg-surface-sunken p-2"
            >
              <h2 className="m-0 mb-2 flex items-center gap-2 px-1 text-xs font-medium text-muted capitalize">
                {column}
                <Badge data-part="column-count">{tickets.length}</Badge>
              </h2>
              <ul
                className={`m-0 grid list-none gap-2 p-0 ${open ? "max-h-32 overflow-y-auto" : ""}`}
              >
                {tickets.map((ticket) => (
                  <TicketCard
                    key={ticket.id}
                    ticket={ticket}
                    selected={ticket.id === open?.id}
                    onOpen={
                      loadTicket
                        ? () => setOpenId(ticket.id === open?.id ? undefined : ticket.id)
                        : undefined
                    }
                    onJump={loadTicket ? setOpenId : undefined}
                  />
                ))}
              </ul>
            </section>
          );
        })}
      </section>
      {open && loadTicket ? (
        <Drawer
          key={open.id}
          ticket={open}
          load={loadTicket}
          tick={tick}
          archive={archive}
          onClose={() => setOpenId(undefined)}
          storage={storage}
          pollMs={pollMs}
        />
      ) : null}
    </div>
  );
}

function TicketCard({
  ticket,
  selected,
  onOpen,
  onJump,
}: {
  ticket: BoardViewTicket;
  selected: boolean;
  onOpen?: () => void;
  onJump?: (id: string) => void;
}) {
  return (
    <li data-ticket={ticket.id} data-running={ticket.running ? "true" : "false"}>
      <button
        type="button"
        data-part="ticket-open"
        aria-pressed={selected}
        disabled={onOpen === undefined}
        onClick={onOpen}
        className={`grid w-full min-w-0 gap-1 rounded-md border bg-surface p-2 text-left text-fg outline-none focus-visible:ring-2 focus-visible:ring-ring ${
          selected ? "border-ring ring-1 ring-ring" : "border-border"
        }`}
      >
        <span className="flex min-w-0 items-center gap-2">
          <span title={ticket.id} className="min-w-0 flex-1 truncate text-xs text-muted">
            {ticket.id}
          </span>
          {ticket.running ? (
            <span
              data-part="pulse"
              role="img"
              aria-label="Building now"
              className="size-2 shrink-0 animate-pulse rounded-full bg-pulse motion-reduce:animate-none"
            />
          ) : null}
        </span>
        <span data-part="ticket-title" title={ticket.title} className="block min-w-0 truncate">
          {ticket.title}
        </span>
        {ticket.archived ? (
          <span data-part="ticket-archived" className="block min-w-0 truncate text-xs text-muted">
            archived
          </span>
        ) : null}
        {ticket.column === "blocked" && ticket.reason !== "" ? (
          <span
            data-part="ticket-reason"
            title={ticket.reason}
            className="block min-w-0 truncate text-xs text-mark-stale"
          >
            {ticket.reason}
          </span>
        ) : null}
      </button>
      {ticket.heldOut ? (
        <HeldOutBadges ticket={ticket} heldOut={ticket.heldOut} onJump={onJump} />
      ) : null}
    </li>
  );
}

/** A red badge for red held-out steps and a grey one for steps not run. The red one links to the follow-up. */
function HeldOutBadges({
  ticket,
  heldOut,
  onJump,
}: {
  ticket: BoardViewTicket;
  heldOut: NonNullable<BoardViewTicket["heldOut"]>;
  onJump?: (id: string) => void;
}) {
  const target = heldOut.followUp ?? ticket.id;
  const badge = (part: string, count: number, label: string, colour: string) => (
    <button
      type="button"
      data-part={part}
      data-target={target}
      disabled={onJump === undefined}
      title={`${label}: ${target}`}
      onClick={() => onJump?.(target)}
      className={`min-w-0 max-w-full truncate rounded-full px-1.5 text-[11px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring ${colour}`}
    >
      {count} {label}
    </button>
  );
  return (
    <div className="mt-1 flex min-w-0 flex-wrap gap-1">
      {heldOut.red > 0
        ? badge("held-out-red", heldOut.red, "held-out red", "bg-mark-stale-bg text-mark-stale")
        : null}
      {heldOut.notRun > 0
        ? badge(
            "held-out-not-run",
            heldOut.notRun,
            "held-out not run",
            "bg-surface-sunken text-muted",
          )
        : null}
    </div>
  );
}

function BoardLoading() {
  return (
    <article
      data-view="board-loading"
      aria-busy="true"
      aria-label="Loading the board"
      className="flex items-start gap-3 overflow-x-auto"
    >
      {[0, 1, 2, 3, 4].map((n) => (
        <div
          key={n}
          className="grid min-w-[200px] flex-1 basis-0 gap-2 rounded-md bg-surface-sunken p-2"
        >
          <Skeleton className="h-3 w-1/3" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ))}
    </article>
  );
}
