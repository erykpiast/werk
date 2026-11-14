// A ticket's drawer, under the board: the brief, the relations, a live log while it builds, and the
// cards that its builds' decisions made. See #ui-board-drawer and #pipe-builder-running.
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { TicketDetail } from "../../server/board/ticket-detail";
import type { BoardViewTicket } from "../../server/board/view";
import { ticketPath, viewPath } from "../../server/view/address";
import type { WriteResult } from "../card-actions";
import { Alert } from "../ui/alert";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Skeleton } from "../ui/skeleton";

export const SIDEBAR_KEY = "werk.board.sidebar";
export const LOG_KEY = "werk.board.log";

/** How often a building ticket's drawer reads again, so the log moves without a reload. */
export const POLL_MS = 1500;

export type DrawerProps = {
  ticket: BoardViewTicket;
  load: (id: string) => Promise<TicketDetail>;
  /** Changes each time the board log grew; each change reads again. */
  tick: number;
  /** Archives the ticket with the server's token; absent when the page cannot write. */
  archive?: (id: string) => Promise<WriteResult>;
  onClose: () => void;
  /** The browser store of the two layout choices. */
  storage: Pick<Storage, "getItem" | "setItem">;
  pollMs?: number;
};

type Read = { state: "loading" } | { state: "failed" } | { state: "ok"; detail: TicketDetail };

/** A choice that persists in the browser: it is read in the first render and written on a change. */
function useChoice(storage: DrawerProps["storage"], key: string, on: string) {
  const [value, setValue] = useState(() => storage.getItem(key) === on);
  const set = (next: boolean) => {
    setValue(next);
    storage.setItem(key, next ? on : "");
  };
  return [value, set] as const;
}

export function Drawer({ ticket, load, tick, archive, onClose, storage, pollMs }: DrawerProps) {
  const [read, setRead] = useState<Read>({ state: "loading" });
  const [folded, setFolded] = useChoice(storage, SIDEBAR_KEY, "folded");
  const [wide, setWide] = useChoice(storage, LOG_KEY, "wide");
  // The board keys the drawer by ticket id, so a new ticket starts with a placeholder.
  const [archiveError, setArchiveError] = useState<string | undefined>();
  const newest = useRef(0);
  const latest = useRef(load);
  latest.current = load;
  const building = ticket.column === "building";

  const reread = useCallback(() => {
    const mine = ++newest.current;
    latest.current(ticket.id).then(
      (detail) => {
        if (mine === newest.current) setRead({ state: "ok", detail });
      },
      () => {
        // A failed reread keeps the drawn detail; only a first read shows the failed state.
        if (mine === newest.current)
          setRead((old) => (old.state === "ok" ? old : { state: "failed" }));
      },
    );
  }, [ticket.id]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new tick or ticket reads again
  useEffect(() => {
    reread();
  }, [tick, reread]);

  useEffect(() => {
    if (!building) return;
    const timer = setInterval(reread, pollMs ?? POLL_MS);
    return () => clearInterval(timer);
  }, [building, reread, pollMs]);

  async function doArchive() {
    if (!archive) return;
    const done = await archive(ticket.id);
    if (done.ok) onClose();
    else setArchiveError(done.error);
  }

  const detail = read.state === "ok" ? read.detail : undefined;
  const canArchive =
    archive !== undefined &&
    !ticket.archived &&
    ["blocked", "ready", "building"].includes(ticket.column);
  const sidebarShown = !wide;

  return (
    <section
      data-part="drawer"
      data-ticket-open={ticket.id}
      aria-label={`Ticket ${ticket.id}`}
      className="grid min-w-0 gap-3 rounded-md border border-border bg-surface p-3"
    >
      <header className="grid min-w-0 gap-1">
        <div className="flex min-w-0 items-center gap-2">
          <span data-part="drawer-id" className="min-w-0 truncate text-xs text-muted">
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
          <span className="flex-1" />
          <a data-part="open-full" href={ticketPath(ticket.id)} className="shrink-0 text-xs">
            Open full view
          </a>
          {canArchive ? (
            <Button data-part="archive" size="sm" variant="ghost" onClick={doArchive}>
              Archive
            </Button>
          ) : null}
          <Button data-part="drawer-close" size="sm" variant="ghost" onClick={onClose}>
            Close
          </Button>
        </div>
        <h2 data-part="drawer-title" className="m-0 text-sm font-medium break-words">
          {ticket.title}
        </h2>
        {detail?.archive === undefined ? null : (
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
      {read.state === "failed" ? (
        <Alert data-part="drawer-failed">
          <p>The ticket could not be read.</p>
          <div>
            <Button size="sm" onClick={reread}>
              Read again
            </Button>
          </div>
        </Alert>
      ) : detail === undefined ? (
        <DrawerLoading />
      ) : (
        <div
          className="grid min-w-0 gap-3"
          style={{
            gridTemplateColumns: !sidebarShown
              ? "minmax(0,1fr)"
              : folded
                ? "minmax(0,1fr) 2rem"
                : "minmax(0,1fr) minmax(12rem,16rem)",
          }}
        >
          <div className="grid min-w-0 content-start gap-3">
            {detail.log === undefined ? null : (
              <Log lines={detail.log} wide={wide} onWide={setWide} />
            )}
            <Brief detail={detail} />
            <Decisions detail={detail} />
          </div>
          {!sidebarShown ? null : folded ? (
            <div data-part="rail" className="flex justify-center">
              <Button
                data-part="sidebar-unfold"
                size="sm"
                variant="ghost"
                aria-label="Show the relations"
                title="Show the relations"
                onClick={() => setFolded(false)}
              >
                ‹
              </Button>
            </div>
          ) : (
            <Sidebar detail={detail} onFold={() => setFolded(true)} />
          )}
        </div>
      )}
    </section>
  );
}

function Heading({ children }: { children: ReactNode }) {
  return <h3 className="m-0 text-xs font-medium text-muted">{children}</h3>;
}

function CardLink({ id, title }: { id: string; title?: string }) {
  return (
    <a href={viewPath(id)} data-card-link={id} className="min-w-0 break-words">
      <code>#{id}</code>
      {title === undefined ? null : ` ${title}`}
    </a>
  );
}

function Brief({ detail }: { detail: TicketDetail }) {
  if (detail.brief === undefined) {
    return (
      <p data-part="brief-missing" className="text-muted">
        The ticket file for this ticket was not found.
      </p>
    );
  }
  return (
    <div data-part="brief" className="grid min-w-0 gap-2">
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
    </div>
  );
}

function Sidebar({ detail, onFold }: { detail: TicketDetail; onFold: () => void }) {
  const { retries } = detail;
  return (
    <aside data-part="sidebar" aria-label="Relations" className="grid min-w-0 content-start gap-3">
      <div className="flex justify-end">
        <Button
          data-part="sidebar-fold"
          size="sm"
          variant="ghost"
          aria-label="Fold the relations"
          title="Fold the relations"
          onClick={onFold}
        >
          ›
        </Button>
      </div>
      <section data-part="cites" className="grid gap-1">
        <Heading>Cited cards</Heading>
        {detail.cites.length === 0 ? (
          <p className="m-0 text-muted">None</p>
        ) : (
          <ul className="m-0 grid list-none gap-1 p-0">
            {detail.cites.map((card) => (
              <li key={card.id} className="flex min-w-0">
                <CardLink id={card.id} title={card.title} />
              </li>
            ))}
          </ul>
        )}
      </section>
      <section data-part="blockers" className="grid gap-1">
        <Heading>Blockers</Heading>
        {detail.blockers.length === 0 ? (
          <p className="m-0 text-muted">None</p>
        ) : (
          <ul className="m-0 grid list-none gap-1 p-0">
            {detail.blockers.map((blocker) => (
              <li key={blocker.id} className="flex min-w-0 items-center gap-2">
                <span className="min-w-0 truncate">{blocker.id}</span>
                {blocker.column === undefined ? null : <Badge>{blocker.column}</Badge>}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section data-part="retries" className="grid gap-1">
        <Heading>Retries spent</Heading>
        <p className="m-0">
          {retries.spent}
          {retries.cap === undefined ? "" : ` of ${retries.cap}`}
        </p>
      </section>
      <section data-part="touches" className="grid gap-1">
        <Heading>Touches</Heading>
        {detail.touches.length === 0 ? (
          <p className="m-0 text-muted">None</p>
        ) : (
          <ul className="m-0 grid list-none gap-1 p-0">
            {detail.touches.map((name) => (
              <li key={name} className="min-w-0 break-words">
                {name}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section data-part="checks" className="grid gap-1">
        <Heading>Checks</Heading>
        {detail.checks.length === 0 ? (
          <p className="m-0 text-muted">None</p>
        ) : (
          <ul className="m-0 grid list-none gap-1 p-0">
            {detail.checks.map((check) => (
              <li key={check} className="min-w-0 break-words">
                <code>{check}</code>
              </li>
            ))}
          </ul>
        )}
      </section>
    </aside>
  );
}

function Log({
  lines,
  wide,
  onWide,
}: {
  lines: NonNullable<TicketDetail["log"]>;
  wide: boolean;
  onWide: (wide: boolean) => void;
}) {
  const list = useRef<HTMLOListElement>(null);
  const atEnd = useRef(true);
  // New lines pull the log down only while the person reads its end.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the scroll follows each new line
  useLayoutEffect(() => {
    const el = list.current;
    if (el && atEnd.current) el.scrollTop = el.scrollHeight;
  }, [lines.length, lines.at(-1)?.at, lines.at(-1)?.text]);
  return (
    <section data-part="drawer-log" aria-label="Session log" className="grid min-w-0 gap-1">
      <div className="flex items-center gap-2">
        <Heading>Log</Heading>
        <span className="flex-1" />
        <Button
          data-part="log-wide"
          size="sm"
          variant="ghost"
          aria-pressed={wide}
          onClick={() => onWide(!wide)}
        >
          {wide ? "Show the relations" : "Hide the relations, double the log"}
        </Button>
      </div>
      <ol
        ref={list}
        data-wide={wide ? "true" : "false"}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling log must take focus for the keyboard
        tabIndex={0}
        aria-label="Session log lines"
        onScroll={(event) => {
          const el = event.currentTarget;
          atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 8;
        }}
        className={`m-0 list-none overflow-y-auto rounded-md bg-surface-sunken p-2 font-mono text-xs ${
          wide ? "h-80" : "h-40"
        }`}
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
    </section>
  );
}

const STATE_CLASS = {
  proposal: "bg-mark-proposed-bg text-mark-proposed",
  accepted: "text-status-decided",
  gone: "text-muted line-through",
} as const;

function Decisions({ detail }: { detail: TicketDetail }) {
  const { decisions } = detail;
  if (decisions === undefined) return null;
  return (
    <section data-part="decisions" className="grid min-w-0 gap-1">
      <Heading>Decisions</Heading>
      {decisions.cards.length === 0 ? (
        <p data-part="no-new-card" className="m-0 min-w-0 break-words">
          No new card.
          {decisions.followed.length === 0 ? null : " The builds followed "}
          {decisions.followed.map((id, n) => (
            <span key={id}>
              {n > 0 ? ", " : ""}
              <CardLink id={id} />
            </span>
          ))}
          {decisions.followed.length === 0 ? null : "."}
        </p>
      ) : (
        <ul className="m-0 grid list-none gap-1 p-0">
          {decisions.cards.map((card) => (
            <li
              key={card.id}
              data-decision-card={card.id}
              data-state={card.state}
              className="flex min-w-0 items-center gap-2"
            >
              {card.state === "gone" ? (
                <span className="min-w-0 break-words">
                  <code>#{card.id}</code> {card.title}
                </span>
              ) : (
                <CardLink id={card.id} title={card.title} />
              )}
              <Badge data-part="decision-state" className={`shrink-0 ${STATE_CLASS[card.state]}`}>
                {card.state}
              </Badge>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function DrawerLoading() {
  return (
    <section
      data-part="drawer-loading"
      aria-busy="true"
      aria-label="Loading the ticket"
      className="grid gap-2"
    >
      <Skeleton className="h-3 w-1/3" />
      <Skeleton className="h-16 w-full" />
    </section>
  );
}
