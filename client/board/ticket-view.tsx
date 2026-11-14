// A ticket's full view: a header over a left rail and a wide pane. The rail holds the brief, the
// blocker graph, the cited cards, the touched modules and the checks, and it stays in view while
// the wide pane scrolls. See #ui-board-ticket-view, #how-stack-in-page-nav and #how-ui-states.
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { type StatusRole, stateTime, statusLine } from "../../server/board/status-line";
import type { StepDetail } from "../../server/board/step-detail";
import type { TicketDetail } from "../../server/board/ticket-detail";
import { BOARD_PATH, ticketPath, viewPath } from "../../server/view/address";
import type { WriteResult } from "../card-actions";
import { Alert } from "../ui/alert";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Skeleton } from "../ui/skeleton";
import { PassTabs } from "./pass-tabs";
import { SessionLog } from "./session-log";
import { TicketMissing } from "./ticket-missing";

export type TicketViewProps = {
  id: string;
  load: (id: string) => Promise<TicketDetail>;
  /** Changes each time the board log grew or the channel reconnected; each change reads again. */
  tick: number;
  /** Archives the ticket with the server's token; absent when the page cannot write. */
  archive?: (id: string) => Promise<WriteResult>;
  /** Called after an archive the server took; the page goes back to the board. */
  onArchived?: () => void;
  /** Reads one step of a pass for the click on its box. */
  loadStep?: (id: string, run: string, stepId: string) => Promise<StepDetail>;
  /** How often a building ticket reads again, in milliseconds. */
  pollMs?: number;
};

type Read =
  | { state: "loading" }
  | { state: "failed" }
  | { state: "missing" }
  | { state: "ok"; detail: TicketDetail };

const POLL_MS = 1500;
/** How often the time in the state counts up on the page, in milliseconds. */
const CLOCK_MS = 30_000;

/** Each state has its own colour role; ready and merging keep the neutral one. */
const ROLE_CLASS: Record<StatusRole, string> = {
  building: "border-line-building bg-line-building-bg text-line-building",
  failed: "border-line-failed bg-line-failed-bg text-line-failed",
  blocked: "border-line-blocked bg-line-blocked-bg text-line-blocked",
  done: "border-line-done bg-line-done-bg text-line-done",
  neutral: "border-border bg-surface-sunken text-fg",
};

export function TicketView({
  id,
  load,
  tick,
  loadStep,
  archive,
  onArchived,
  pollMs,
}: TicketViewProps) {
  const [read, setRead] = useState<Read>({ state: "loading" });
  const [archiveError, setArchiveError] = useState<string | undefined>();
  const [now, setNow] = useState(() => Date.now());
  const newest = useRef(0);
  const latest = useRef(load);
  latest.current = load;

  const reread = useCallback(() => {
    const mine = ++newest.current;
    latest.current(id).then(
      (detail) => {
        if (mine === newest.current) setRead({ state: "ok", detail });
      },
      (error) => {
        if (mine !== newest.current) return;
        if (error instanceof TicketMissing) setRead({ state: "missing" });
        else setRead((old) => (old.state === "ok" ? old : { state: "failed" }));
      },
    );
  }, [id]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new tick or ticket reads again
  useEffect(() => {
    reread();
  }, [tick, reread]);

  const building = read.state === "ok" && read.detail.column === "building";
  useEffect(() => {
    if (!building) return;
    const timer = setInterval(reread, pollMs ?? POLL_MS);
    return () => clearInterval(timer);
  }, [building, reread, pollMs]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), CLOCK_MS);
    return () => clearInterval(timer);
  }, []);

  if (read.state === "missing") return <NotFound id={id} />;
  if (read.state === "failed") {
    return (
      <Alert data-part="ticket-failed">
        <p>The ticket could not be read.</p>
        <div>
          <Button size="sm" onClick={reread}>
            Read again
          </Button>
        </div>
      </Alert>
    );
  }
  if (read.state === "loading") return <TicketLoading id={id} />;

  const { detail } = read;
  const inState = stateTime(detail.status.since, now);
  const line = statusLine(
    {
      ...detail.status,
      column: detail.column,
      running: detail.running,
      reason: detail.reason,
      blockers: detail.blockers,
    },
    now,
  );
  const canArchive =
    archive !== undefined &&
    detail.archive === undefined &&
    ["blocked", "ready", "building"].includes(detail.column);

  async function doArchive() {
    if (!archive) return;
    const done = await archive(id);
    if (done.ok) onArchived?.();
    else setArchiveError(done.error);
  }

  return (
    <article data-view="ticket" data-ticket-view={id} className="grid min-w-0 gap-3">
      <header className="grid min-w-0 gap-1">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span data-part="ticket-id" className="min-w-0 truncate text-xs text-muted" title={id}>
            {id}
          </span>
          <Badge data-part="state-chip" data-state={detail.column}>
            {inState === undefined ? detail.column : `${detail.column} · ${inState}`}
          </Badge>
          {detail.running ? (
            <span
              data-part="pulse"
              role="img"
              aria-label="Building now"
              className="size-2 shrink-0 animate-pulse rounded-full bg-pulse motion-reduce:animate-none"
            />
          ) : null}
          <span className="flex-1" />
          {canArchive ? (
            <Button data-part="archive" size="sm" variant="ghost" onClick={doArchive}>
              Archive
            </Button>
          ) : null}
          <a data-part="ticket-close" href={BOARD_PATH} className="shrink-0 text-sm">
            Close
          </a>
        </div>
        <h2 data-part="ticket-title" className="m-0 text-base font-medium break-words">
          {detail.title}
        </h2>
        {detail.reason === "" ? null : (
          <p data-part="ticket-reason" className="m-0 min-w-0 break-words text-xs text-muted">
            {detail.reason}
          </p>
        )}
        {detail.archive === undefined ? null : (
          <p data-part="archived-by" className="m-0 min-w-0 break-words text-xs text-muted">
            archived by {detail.archive.actor}: {detail.archive.reason}
          </p>
        )}
        {archiveError === undefined ? null : (
          <Alert data-part="archive-error">
            <p>{archiveError}</p>
          </Alert>
        )}
      </header>
      <div className="flex min-w-0 flex-wrap items-start gap-4">
        <aside
          data-part="rail"
          aria-label="Ticket brief and relations"
          className="sticky top-24 grid max-h-[calc(100vh-7rem)] min-w-0 grow basis-60 content-start gap-3 overflow-y-auto"
          style={{ maxWidth: "20rem" }}
        >
          <Brief detail={detail} />
          <Graph detail={detail} />
          <Cites detail={detail} />
          <List part="touches" heading="Touches" items={detail.touches} />
          <List part="checks" heading="Checks" items={detail.checks} code />
        </aside>
        <section
          data-part="wide-pane"
          aria-label="Status and passes"
          className="grid min-w-0 grow basis-80 content-start gap-3"
        >
          <div
            data-part="status-line"
            data-role={line.role}
            className={`grid min-w-0 gap-0.5 rounded-md border px-3 py-2 ${ROLE_CLASS[line.role]}`}
          >
            <p data-part="status-first" className="m-0 min-w-0 break-words font-medium">
              {line.first}
            </p>
            <p data-part="status-second" className="m-0 min-w-0 break-words text-xs">
              {line.second}
            </p>
          </div>
          {detail.log === undefined ? null : <SessionLog lines={detail.log} />}
          <PassTabs
            passes={detail.passes}
            {...(loadStep
              ? { loadStep: (run: string, stepId: string) => loadStep(id, run, stepId) }
              : {})}
          />
        </section>
      </div>
    </article>
  );
}

function Heading({ children }: { children: ReactNode }) {
  return <h3 className="m-0 text-xs font-medium text-muted">{children}</h3>;
}

function Brief({ detail }: { detail: TicketDetail }) {
  if (detail.brief === undefined) {
    return (
      <p data-part="brief-missing" className="m-0 text-muted">
        The ticket file for this ticket was not found.
      </p>
    );
  }
  return (
    <section data-part="brief" className="grid min-w-0 gap-2">
      <Heading>What to build</Heading>
      <p className="m-0 break-words whitespace-pre-wrap">{detail.brief.what}</p>
      <Heading>Acceptance criteria</Heading>
      <ul data-part="criteria" className="m-0 grid list-none gap-1 p-0">
        {detail.brief.criteria.map((criterion) => (
          <li key={criterion.text} className="flex min-w-0 gap-2">
            <span aria-hidden className="text-muted">
              {criterion.done ? "☑" : "☐"}
            </span>
            <span className="min-w-0 break-words">{criterion.text}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

type Node = { id: string; column?: string };

function Chip({ node }: { node: Node }) {
  return (
    <a
      href={ticketPath(node.id)}
      data-ticket-chip={node.id}
      title={node.id}
      className="flex min-w-0 items-center gap-1 rounded-md border border-border px-1.5 py-0.5 text-xs"
    >
      <span className="min-w-0 truncate">{node.id}</span>
      {node.column === undefined ? null : <Badge data-part="chip-state">{node.column}</Badge>}
    </a>
  );
}

function Side({ part, nodes }: { part: string; nodes: Node[] }) {
  return (
    <ul data-part={part} className="m-0 grid min-w-0 list-none content-center gap-1 p-0">
      {nodes.length === 0 ? (
        <li
          data-part="empty-slot"
          className="rounded-md border border-dashed border-border px-1.5 py-0.5 text-center text-xs text-muted"
        >
          none
        </li>
      ) : (
        nodes.map((node) => (
          <li key={node.id} className="min-w-0">
            <Chip node={node} />
          </li>
        ))
      )}
    </ul>
  );
}

/** The tickets that block this one on the left, this one in the middle, the tickets it blocks on the right. */
function Graph({ detail }: { detail: TicketDetail }) {
  return (
    <section data-part="graph" aria-label="Blockers" className="grid min-w-0 gap-1">
      <Heading>Blocked by, this ticket, blocks</Heading>
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1">
        <Side part="blocked-by" nodes={detail.blockers} />
        <span
          data-part="graph-self"
          title={detail.id}
          className="max-w-20 truncate rounded-md bg-surface-sunken px-1.5 py-0.5 text-xs font-medium"
        >
          {detail.id}
        </span>
        <Side part="blocks" nodes={detail.blocks} />
      </div>
    </section>
  );
}

function Cites({ detail }: { detail: TicketDetail }) {
  return (
    <section data-part="cites" className="grid min-w-0 gap-1">
      <Heading>Cited cards</Heading>
      {detail.cites.length === 0 ? (
        <p className="m-0 text-muted">None</p>
      ) : (
        <ul className="m-0 grid list-none gap-1 p-0">
          {detail.cites.map((card) => (
            <li key={card.id} className="flex min-w-0">
              <a href={viewPath(card.id)} data-card-link={card.id} className="min-w-0 break-words">
                <code>#{card.id}</code>
                {card.title === undefined ? null : ` ${card.title}`}
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function List({
  part,
  heading,
  items,
  code,
}: {
  part: string;
  heading: string;
  items: string[];
  code?: boolean;
}) {
  return (
    <section data-part={part} className="grid min-w-0 gap-1">
      <Heading>{heading}</Heading>
      {items.length === 0 ? (
        <p className="m-0 text-muted">None</p>
      ) : (
        <ul className="m-0 grid list-none gap-1 p-0">
          {items.map((item) => (
            <li key={item} className="min-w-0 break-words">
              {code ? <code>{item}</code> : item}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function NotFound({ id }: { id: string }) {
  return (
    <article data-view="ticket-notfound" className="grid min-w-0 gap-2">
      <h2 className="m-0 text-base font-medium">Ticket not found</h2>
      <p className="m-0 min-w-0 break-words text-muted">
        No ticket <code>{id}</code> is on the board.
      </p>
      <a data-part="back-to-board" href={BOARD_PATH} className="text-sm">
        Back to the board
      </a>
    </article>
  );
}

function TicketLoading({ id }: { id: string }) {
  return (
    <article
      data-view="ticket-loading"
      aria-busy="true"
      aria-label="Loading the ticket"
      className="grid min-w-0 gap-2"
    >
      <span className="min-w-0 truncate text-xs text-muted">{id}</span>
      <Skeleton className="h-4 w-1/2" />
      <Skeleton className="h-24 w-full" />
    </article>
  );
}
