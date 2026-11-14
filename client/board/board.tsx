// The board view: a row of plan cards, then one column per ticket state with each ticket as a small
// card, and a pulse on a building ticket whose session runs. See #ui-board-plan, #ui-board-columns
// and #pipe-builder-running.
// The page reads the board on load and again on each signal; it never patches from a signal.
import { useEffect, useRef, useState } from "react";
import type { PlanDetail } from "../../server/board/plan-detail";
import type { TicketDetail } from "../../server/board/ticket-detail";
import type { BoardView } from "../../server/board/view";
import type { WriteResult } from "../card-actions";
import { planDrawerOfHash, planOfHash } from "../place";
import { Alert } from "../ui/alert";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Skeleton } from "../ui/skeleton";
import { Drawer } from "./drawer";
import { PlanCard } from "./plan-card";
import { PlanDrawer } from "./plan-drawer";
import type { Send } from "./subtree-run";
import { TicketCard } from "./ticket-card";

export type BoardProps = {
  /** Reads the board from the server. */
  load: () => Promise<BoardView>;
  /** Changes each time the board log grew or the channel reconnected; each change reads again. */
  tick: number;
  /** Reads one plan for its drawer. Without it a plan card does not open. */
  loadPlan?: (subtree: string) => Promise<PlanDetail>;
  /** Reads one ticket for its drawer. Without it a ticket does not open. */
  loadTicket?: (id: string) => Promise<TicketDetail>;
  /** Archives a ticket with the server's token. Without it the drawer has no Archive button. */
  archive?: (id: string) => Promise<WriteResult>;
  /** Triggers a ready ticket inside a run in progress. Without it no ticket has a trigger icon. */
  trigger?: (id: string) => Promise<WriteResult>;
  /** Sends a write with the server's token: Resume and Restart. Without it the plan card has no controls. */
  send?: Send;
  /** The browser store of the drawer's two layout choices. */
  storage?: Pick<Storage, "getItem" | "setItem">;
  /** How often a building ticket's drawer reads again, in milliseconds. */
  pollMs?: number;
};

type Read = { state: "loading" } | { state: "failed" } | { state: "ok"; view: BoardView };

export function Board({
  load,
  tick,
  loadTicket,
  loadPlan,
  archive,
  trigger,
  send,
  storage,
  pollMs,
}: BoardProps) {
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
      loadPlan={loadPlan}
      archive={archive}
      trigger={trigger}
      send={send}
      storage={storage ?? window.localStorage}
      pollMs={pollMs}
    />
  );
}

type ColumnsProps = Pick<
  BoardProps,
  "loadTicket" | "loadPlan" | "archive" | "trigger" | "send" | "pollMs" | "tick"
> & {
  view: BoardView;
  storage: NonNullable<BoardProps["storage"]>;
};

function Columns({
  view,
  tick,
  loadTicket,
  loadPlan,
  archive,
  trigger,
  send,
  storage,
  pollMs,
}: ColumnsProps) {
  const [openId, setOpenTicket] = useState<string | undefined>();
  const [planOpenId, setPlanOpen] = useState<string | undefined>(() =>
    planDrawerOfHash(window.location.hash),
  );
  // One drawer shows at a time, in the same place under the board.
  const setOpenId = (id: string | undefined) => {
    setOpenTicket(id);
    if (id !== undefined) setPlanOpen(undefined);
  };
  const [digestRun, setDigestRun] = useState<string | undefined>();
  const [planPick, setPlanPick] = useState<string | undefined>(() =>
    planOfHash(window.location.hash),
  );
  // A link to a plan card picks it, also while the board is already open.
  useEffect(() => {
    const pick = () => {
      const picked = planOfHash(window.location.hash);
      if (picked !== undefined) setPlanPick(picked);
      // A link that names a plan drawer opens it and drops any ticket drawer.
      const drawer = planDrawerOfHash(window.location.hash);
      if (drawer !== undefined) {
        setPlanPick(drawer);
        setPlanOpen(drawer);
        setOpenTicket(undefined);
      }
    };
    window.addEventListener("hashchange", pick);
    return () => window.removeEventListener("hashchange", pick);
  }, []);
  const lines = view.subtrees;
  const digest = lines.find((line) => line.digest?.run === digestRun)?.digest;
  // A ticket that left the board, planned away, closes its drawer; an archived one stays until a restore.
  const planOf = (planId: string) => lines.find((line) => line.plan.plan === planId)?.subtree;
  const running = (ticketId: string) =>
    lines.some((line) => line.run.state === "running" && ticketId.startsWith(`${line.subtree}/`));
  const open = view.tickets.find((ticket) => ticket.id === openId);
  const planOpen = lines.find((line) => line.subtree === planOpenId);
  return (
    <div className="grid gap-3">
      {view.tickets.length === 0 ? (
        <p data-part="board-empty" className="text-muted">
          No tickets are on the board yet. A plan puts its tickets here.
        </p>
      ) : null}
      {lines.length === 0 ? null : (
        <ul
          data-part="plan-cards"
          aria-label="Plans"
          className="m-0 flex min-w-0 list-none items-start gap-2 overflow-x-auto p-0 pb-1"
        >
          {lines.map((line) => (
            <PlanCard
              key={line.subtree}
              state={line}
              send={send}
              onOpenDigest={setDigestRun}
              selected={line.subtree === planPick}
              open={line.subtree === planOpen?.subtree}
              onOpen={
                loadPlan
                  ? () => {
                      setPlanOpen(line.subtree === planOpenId ? undefined : line.subtree);
                      setOpenTicket(undefined);
                    }
                  : undefined
              }
            />
          ))}
        </ul>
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
        className={`flex items-start gap-3 overflow-x-auto ${open || planOpen ? "" : "pb-2"}`}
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
                    onSelectPlan={(planId) => setPlanPick(planOf(planId))}
                    trigger={
                      trigger && ticket.column === "ready" && !ticket.archived && running(ticket.id)
                        ? trigger
                        : undefined
                    }
                  />
                ))}
              </ul>
            </section>
          );
        })}
      </section>
      {planOpen && loadPlan ? (
        <PlanDrawer
          key={planOpen.subtree}
          subtree={planOpen.subtree}
          load={loadPlan}
          tick={tick}
          onClose={() => setPlanOpen(undefined)}
          pollMs={pollMs}
        />
      ) : null}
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
