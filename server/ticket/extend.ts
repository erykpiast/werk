// Decides which ticket files a plan puts back and which it renumbers after a ticket writer ran.
// See #plan-extend, #pipe-board-replan and #plan-ticket-checks.
import type { BoardState, BoardTicket } from "../board/fold";
import { ticketNumber } from "./parse";
import { followBlockers, renumber, type TicketFile } from "./renumber";

export type ExtendInput = {
  subtree: string;
  /** The ticket files before the writer ran. */
  before: TicketFile[];
  /** The ticket files after the writer ran. */
  after: TicketFile[];
  board: BoardState;
  /** The names of the files in `after` that fail their own checks. */
  failed: Set<string>;
};

export type Extension = {
  /** The folder as the plan must leave it, in file name order. */
  files: TicketFile[];
  /** One line per file that is put back, kept, deleted or renumbered. */
  report: string[];
};

/** The number of each ticket of the subtree that the board holds, archived ones included. */
function boardTickets(subtree: string, board: BoardState): Map<number, BoardTicket> {
  const held = new Map<number, BoardTicket>();
  const prefix = `${subtree}/`;
  for (const [id, ticket] of board.tickets) {
    if (!id.startsWith(prefix)) continue;
    const n = Number(id.slice(prefix.length));
    if (Number.isInteger(n)) held.set(n, ticket);
  }
  return held;
}

const byName = (a: TicketFile, b: TicketFile) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

export function extendFiles(input: ExtendInput): Extension {
  const { subtree, board } = input;
  const held = boardTickets(subtree, board);
  const highest = Math.max(0, ...held.keys());
  const before = new Map<number, TicketFile>();
  for (const f of input.before) {
    const n = ticketNumber(f.name);
    if (n !== undefined && !before.has(n)) before.set(n, f);
  }
  const report: string[] = [];
  const kept: TicketFile[] = [];
  const unplaced: TicketFile[] = [];
  const seen = new Set<number>();

  for (const f of [...input.after].sort(byName)) {
    const n = ticketNumber(f.name);
    const ticket = n === undefined ? undefined : held.get(n);
    const old = n === undefined ? undefined : before.get(n);
    if (n === undefined || ticket === undefined || old === undefined) {
      unplaced.push(f);
      continue;
    }
    const id = `${subtree}/${n}`;
    if (seen.has(n)) {
      // A second file with the number of a ticket the board holds has no ticket of its own.
      unplaced.push(f);
      continue;
    }
    seen.add(n);
    const same = f.name === old.name && f.text === old.text;
    if (ticket.archived) {
      // An archived ticket's file stays as it was. A different file at its number is a new ticket.
      kept.push(old);
      if (!same) {
        unplaced.push(f);
      }
    } else if (ticket.column === "blocked" || ticket.column === "ready") {
      if (same) kept.push(f);
      else if (input.failed.has(f.name)) {
        kept.push(old);
        report.push(`kept the old text of ${id}: the new text fails its own checks`);
      } else kept.push(f);
    } else {
      kept.push(old);
      if (!same) report.push(`put back ${id}: ${ticket.column}, the writer changed it`);
    }
  }

  // A file that the writer deleted comes back when its ticket is not open.
  for (const [n, old] of before) {
    const ticket = held.get(n);
    if (ticket === undefined || seen.has(n)) continue;
    if (ticket.archived || !["blocked", "ready"].includes(ticket.column)) {
      kept.push(old);
      if (!ticket.archived) {
        report.push(`put back ${subtree}/${n}: ${ticket.column}, the writer deleted it`);
      }
    } else {
      report.push(`${subtree}/${n} is open and the writer deleted its file`);
    }
  }

  const moved = renumber(unplaced, new Set(), highest);
  const map = new Map<number, number>();
  for (const { from, file } of moved) {
    const old = ticketNumber(from);
    const now = ticketNumber(file.name);
    if (old !== undefined && now !== undefined && !map.has(old)) map.set(old, now);
    report.push(`renumbered ${from} to ${file.name}: its number is not free on the board`);
  }
  const numberless = unplaced.filter((f) => ticketNumber(f.name) === undefined);
  const followed = kept.map((f) => {
    const n = ticketNumber(f.name);
    const ticket = n === undefined ? undefined : held.get(n);
    const open =
      ticket !== undefined && !ticket.archived && ["blocked", "ready"].includes(ticket.column);
    const fromWriter = input.after.some((a) => a.name === f.name && a.text === f.text);
    return open && fromWriter ? { name: f.name, text: followBlockers(f.text, map) } : f;
  });
  return { files: [...followed, ...moved.map((m) => m.file), ...numberless].sort(byName), report };
}
