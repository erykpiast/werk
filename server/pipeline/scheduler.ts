// The scheduler of the merge loop: which tickets to release, build and merge next.
// See #build-parallel, #build-stuck-park and #build-column-live. Pure: the board and the ticket
// files are read by the caller, and the answer is a list of ids.
import type { Column } from "../board/ticket-moves";
import { STOP_PREFIX, WAITS_PREFIX } from "../board/ticket-reasons";

/** One ticket of the run as the scheduler reads it. */
export type SchedTicket = {
  id: string;
  column: Column;
  archived: boolean;
  /** A cited card changed since the plan; the ticket does not start. */
  marked: boolean;
  blockedBy: string[];
  reason: string;
  rank: number;
  /** The module names from the ticket's touches line, as written. */
  touches: string[];
};

export type ScheduleInput = {
  tickets: SchedTicket[];
  /** The tickets whose build this loop runs now. */
  active: string[];
  /** The most tickets that build at once. */
  cap: number;
  /** Tickets whose merge went back to the builder; their next merge goes first. */
  conflicted?: string[];
};

export type Schedule = {
  /** Blocked tickets whose every blocker has merged: move them to ready. */
  release: string[];
  /** Tickets to start building now, in order. */
  start: string[];
  /** Tickets in merging, in the order the merge queue takes them. */
  merge: string[];
  /** True when nothing more can build or merge: every ticket is merged, parked or waits on a parked one. */
  finished: boolean;
};

/** A touches name as the compare reads it: trimmed and in lower case. */
export const touchKey = (name: string): string => name.trim().toLowerCase();

const keysOf = (ticket: SchedTicket | undefined): string[] =>
  (ticket?.touches ?? []).map(touchKey).filter((key) => key !== "");

export function schedule(input: ScheduleInput): Schedule {
  const { tickets, cap } = input;
  const byId = new Map(tickets.map((t) => [t.id, t]));
  const active = new Set(input.active);
  const conflicted = new Set(input.conflicted ?? []);
  const merged = (id: string) => byId.get(id)?.column === "done";
  const open = (t: SchedTicket) => t.blockedBy.some((id) => !merged(id));
  const live = tickets.filter((t) => !t.archived);

  const release = live
    .filter((t) => t.column === "blocked" && !t.marked)
    .filter((t) => t.reason.startsWith(WAITS_PREFIX) && !open(t))
    .map((t) => t.id);

  // A ticket that an earlier stop or a conflict left goes first; the rest follow the board's order.
  const candidates = live
    .filter(
      (t) =>
        !active.has(t.id) &&
        !t.marked &&
        ((t.column === "ready" && !open(t)) || t.column === "building"),
    )
    .sort((a, b) => {
      const first = (t: SchedTicket) =>
        t.column === "building" || t.reason.startsWith(STOP_PREFIX) ? 0 : 1;
      return first(a) - first(b) || a.rank - b.rank;
    });

  const used = new Set<string>();
  for (const id of active) for (const key of keysOf(byId.get(id))) used.add(key);
  const start: string[] = [];
  for (const ticket of candidates) {
    if (active.size + start.length >= cap) break;
    const keys = keysOf(ticket);
    if (keys.some((key) => used.has(key))) continue;
    for (const key of keys) used.add(key);
    start.push(ticket.id);
  }

  const merge = live
    .filter((t) => t.column === "merging")
    .sort((a, b) => Number(conflicted.has(b.id)) - Number(conflicted.has(a.id)) || a.rank - b.rank)
    .map((t) => t.id);

  const finished =
    release.length === 0 && candidates.length === 0 && merge.length === 0 && active.size === 0;
  return { release, start, merge, finished };
}
