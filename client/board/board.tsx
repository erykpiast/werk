// The board view: one column per ticket state, each ticket as a small card, and a pulse on a
// building ticket whose session runs. See #ui-board-columns and #pipe-builder-running.
// The page reads the board on load and again on each signal; it never patches from a signal.
import { useEffect, useRef, useState } from "react";
import type { BoardView, BoardViewTicket } from "../../server/board/view";
import { Alert } from "../ui/alert";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { Skeleton } from "../ui/skeleton";

export type BoardProps = {
  /** Reads the board from the server. */
  load: () => Promise<BoardView>;
  /** Changes each time the board log grew or the channel reconnected; each change reads again. */
  tick: number;
};

type Read = { state: "loading" } | { state: "failed" } | { state: "ok"; view: BoardView };

export function Board({ load, tick }: BoardProps) {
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
  return <Columns view={read.view} />;
}

function Columns({ view }: { view: BoardView }) {
  return (
    <div className="grid gap-3">
      {view.tickets.length === 0 ? (
        <p data-part="board-empty" className="text-muted">
          No tickets are on the board yet. A plan puts its tickets here.
        </p>
      ) : null}
      <section
        data-view="board"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a sideways scroll area must take focus for the keyboard
        tabIndex={0}
        aria-label="Ticket board"
        className="flex items-start gap-3 overflow-x-auto pb-2"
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
              <ul className="m-0 grid list-none gap-2 p-0">
                {tickets.map((ticket) => (
                  <TicketCard key={ticket.id} ticket={ticket} />
                ))}
              </ul>
            </section>
          );
        })}
      </section>
    </div>
  );
}

function TicketCard({ ticket }: { ticket: BoardViewTicket }) {
  return (
    <li data-ticket={ticket.id} data-running={ticket.running ? "true" : "false"}>
      <Card className="grid min-w-0 gap-1 p-2">
        <div className="flex min-w-0 items-center gap-2">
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
        </div>
        <p data-part="ticket-title" title={ticket.title} className="min-w-0 truncate">
          {ticket.title}
        </p>
        {ticket.passes.length > 0 ? (
          <div className="flex min-w-0 items-center gap-2 text-xs">
            <ul data-part="pipeline" className="m-0 flex list-none flex-wrap gap-1 p-0">
              {ticket.passes.map((pass) => (
                <li
                  key={`${pass.build}/${pass.pass}`}
                  data-pass={`${pass.build}/${pass.pass}`}
                  data-result={pass.result}
                  data-free={pass.free ? "true" : "false"}
                  title={`${pass.build} pass ${pass.pass}${pass.class ? `: ${pass.class}` : ""}`}
                  className={
                    pass.result !== "red"
                      ? "text-muted"
                      : pass.free
                        ? "text-muted"
                        : "text-mark-stale"
                  }
                >
                  {pass.result === "red" ? "✗" : "✓"}
                </li>
              ))}
            </ul>
            <span data-part="counted" className="text-muted">
              {ticket.counted} of {ticket.cap} counted passes
            </span>
          </div>
        ) : null}
        {ticket.column === "blocked" && ticket.reason !== "" ? (
          <p
            data-part="ticket-reason"
            title={ticket.reason}
            className="min-w-0 truncate text-xs text-mark-stale"
          >
            {ticket.reason}
          </p>
        ) : null}
      </Card>
    </li>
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
