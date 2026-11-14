// A plan's drawer, under the board in the place of the ticket drawer: both writers' session logs, the live log of
// the final held-out run, the spec, the tickets and how the plan ended. See #ui-board-plan and #how-ui-states.
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { LogPart, PlanDetail } from "../../server/board/plan-detail";
import { ticketPath, viewPath } from "../../server/view/address";
import { Alert } from "../ui/alert";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Skeleton } from "../ui/skeleton";
import { POLL_MS } from "./drawer";

export type PlanDrawerProps = {
  subtree: string;
  load: (subtree: string) => Promise<PlanDetail>;
  /** Changes each time the board log grew; each change reads again. */
  tick: number;
  onClose: () => void;
  pollMs?: number;
};

type Read = { state: "loading" } | { state: "failed" } | { state: "ok"; detail: PlanDetail };

/** The states while a session of the plan can still add log lines, so the drawer reads again by itself. */
const LIVE = ["creating", "final check"];

export function PlanDrawer({ subtree, load, tick, onClose, pollMs }: PlanDrawerProps) {
  const [read, setRead] = useState<Read>({ state: "loading" });
  const newest = useRef(0);
  const latest = useRef(load);
  latest.current = load;

  const reread = useCallback(() => {
    const mine = ++newest.current;
    latest.current(subtree).then(
      (detail) => {
        if (mine === newest.current) setRead({ state: "ok", detail });
      },
      () => {
        // A failed reread keeps the drawn detail; only a first read shows the failed state.
        if (mine === newest.current)
          setRead((old) => (old.state === "ok" ? old : { state: "failed" }));
      },
    );
  }, [subtree]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new tick reads again
  useEffect(() => {
    reread();
  }, [tick, reread]);

  const detail = read.state === "ok" ? read.detail : undefined;
  const live = detail !== undefined && LIVE.includes(detail.state);
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(reread, pollMs ?? POLL_MS);
    return () => clearInterval(timer);
  }, [live, reread, pollMs]);

  return (
    <section
      data-part="plan-drawer"
      data-plan-open={subtree}
      aria-label={`Plan ${subtree}`}
      className="grid min-w-0 gap-3 rounded-md border border-border bg-surface p-3"
    >
      <header className="flex min-w-0 items-center gap-2">
        <a
          data-part="plan-drawer-id"
          href={viewPath(subtree)}
          title={subtree}
          className="min-w-0 flex-1 truncate text-xs"
        >
          {subtree}
        </a>
        {detail === undefined ? null : (
          <Badge data-part="plan-drawer-state" className="shrink-0">
            {detail.state}
          </Badge>
        )}
        <Button data-part="plan-drawer-close" size="sm" variant="ghost" onClick={onClose}>
          Close
        </Button>
      </header>
      {read.state === "failed" ? (
        <Alert data-part="plan-drawer-failed">
          <p>The plan could not be read.</p>
          <div>
            <Button size="sm" onClick={reread}>
              Read again
            </Button>
          </div>
        </Alert>
      ) : detail === undefined ? (
        <PlanDrawerLoading />
      ) : (
        <div className="grid min-w-0 content-start gap-3">
          <End detail={detail} />
          <Logs title="Spec writer" part="spec-writer" log={detail.specWriter} />
          <Logs title="Ticket writer" part="ticket-writer" log={detail.ticketWriter} />
          <Logs title="Final held-out check" part="final-check" log={detail.finalCheck} />
          <Spec detail={detail} />
          <Tickets detail={detail} />
        </div>
      )}
    </section>
  );
}

function Heading({ children }: { children: ReactNode }) {
  return <h3 className="m-0 text-xs font-medium text-muted">{children}</h3>;
}

function End({ detail }: { detail: PlanDetail }) {
  return (
    <section data-part="plan-end" className="grid min-w-0 gap-1">
      <Heading>How the plan ended</Heading>
      {detail.end === undefined ? (
        <p data-part="plan-end-none" className="m-0 min-w-0 break-words text-muted">
          {detail.state === "creating"
            ? "The plan is still running."
            : detail.plan === undefined
              ? "No plan record exists for these tickets."
              : "The plan has no end recorded."}
        </p>
      ) : (
        <p className="m-0 min-w-0 break-words">
          <Badge data-part="plan-end-how" className="mr-2">
            {detail.end.how}
          </Badge>
          <span data-part="plan-end-reason">{detail.end.reason}</span>
        </p>
      )}
    </section>
  );
}

const NOT_STARTED: Record<string, string> = {
  "spec-writer": "The spec writer has not started yet.",
  "ticket-writer": "The ticket writer has not started yet.",
  "final-check": "The final held-out run has not started yet.",
};

function Logs({ title, part, log }: { title: string; part: string; log: LogPart }) {
  const list = useRef<HTMLOListElement>(null);
  const atEnd = useRef(true);
  const lines = log.state === "running" || log.state === "ended" ? log.lines : [];
  // New lines pull the log down only while the person reads its end.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the scroll follows each new line
  useLayoutEffect(() => {
    const el = list.current;
    if (el && atEnd.current) el.scrollTop = el.scrollHeight;
  }, [lines.length, lines.at(-1)?.at, lines.at(-1)?.text]);
  return (
    <section
      data-part="plan-log"
      data-log={part}
      data-log-state={log.state}
      aria-label={title}
      className="grid min-w-0 gap-1"
    >
      <div className="flex min-w-0 items-center gap-2">
        <Heading>{title}</Heading>
        {log.state === "running" ? (
          <span
            data-part="pulse"
            role="img"
            aria-label="Working now"
            className="size-2 shrink-0 animate-pulse rounded-full bg-pulse motion-reduce:animate-none"
          />
        ) : null}
        {log.state === "ended" && log.result !== undefined ? (
          <Badge data-part="log-result" className="shrink-0">
            {log.result}
          </Badge>
        ) : null}
      </div>
      {log.state === "not-started" ? (
        <p data-part="log-not-started" className="m-0 min-w-0 break-words text-muted">
          {NOT_STARTED[part]}
        </p>
      ) : log.state === "failed" ? (
        <Alert data-part="log-failed">
          <p>The session log could not be read.</p>
        </Alert>
      ) : (
        <ol
          ref={list}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling log must take focus for the keyboard
          tabIndex={0}
          aria-label={`${title} lines`}
          onScroll={(event) => {
            const el = event.currentTarget;
            atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 8;
          }}
          className="m-0 h-32 list-none overflow-y-auto rounded-md bg-surface-sunken p-2 font-mono text-xs"
        >
          {lines.length === 0 ? (
            <li data-part="log-empty" className="text-muted">
              No session line yet.
            </li>
          ) : (
            lines.map((line, n) => (
              <li
                // biome-ignore lint/suspicious/noArrayIndexKey: log lines have no id, and they only append
                key={n}
                data-part="log-line"
                data-overseer={line.overseer ? "true" : "false"}
                className={`flex min-w-0 gap-2 ${line.overseer ? "text-mark-postponed" : ""}`}
              >
                <time dateTime={line.at} className="shrink-0 text-muted">
                  {line.at}
                </time>
                <span className="min-w-0 truncate" title={line.text}>
                  {line.text}
                </span>
              </li>
            ))
          )}
        </ol>
      )}
    </section>
  );
}

function Spec({ detail }: { detail: PlanDetail }) {
  return (
    <section data-part="plan-spec" className="grid min-w-0 gap-1">
      <Heading>Spec</Heading>
      {detail.spec === undefined ? (
        <p data-part="spec-missing" className="m-0 min-w-0 break-words text-muted">
          The plan has written no spec yet.
        </p>
      ) : (
        <pre
          data-part="spec-text"
          className="m-0 max-h-64 min-w-0 overflow-y-auto rounded-md bg-surface-sunken p-2 text-xs break-words whitespace-pre-wrap"
        >
          {detail.spec}
        </pre>
      )}
    </section>
  );
}

function Tickets({ detail }: { detail: PlanDetail }) {
  return (
    <section data-part="plan-tickets" className="grid min-w-0 gap-1">
      <Heading>Tickets</Heading>
      {detail.tickets.length === 0 ? (
        <p data-part="tickets-empty" className="m-0 min-w-0 break-words text-muted">
          The plan has written no ticket yet.
        </p>
      ) : (
        <ul className="m-0 grid list-none gap-1 p-0">
          {detail.tickets.map((ticket) => (
            <li
              key={ticket.number}
              data-plan-ticket={ticket.id ?? ""}
              className="flex min-w-0 items-center gap-2"
            >
              {ticket.id === undefined ? (
                <span className="min-w-0 break-words">{ticket.title}</span>
              ) : (
                <a href={ticketPath(ticket.id)} className="min-w-0 break-words">
                  <code>{ticket.id}</code> {ticket.title}
                </a>
              )}
              {ticket.column === undefined ? null : (
                <Badge className="shrink-0">{ticket.archived ? "archived" : ticket.column}</Badge>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function PlanDrawerLoading() {
  return (
    <section
      data-part="plan-drawer-loading"
      aria-busy="true"
      aria-label="Loading the plan"
      className="grid gap-2"
    >
      <Skeleton className="h-3 w-1/3" />
      <Skeleton className="h-16 w-full" />
    </section>
  );
}
