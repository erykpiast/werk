// The set checks: cards cited, stories delivered and blocked_by, over the tickets that passed
// their own checks. See #plan-ticket-set-checks.
import type { Failure } from "./failure";
import { listOf, numbersOf, type Ticket, ticketNumber } from "./parse";

export type SetInput = {
  /** The tickets that passed their own checks. */
  tickets: Ticket[];
  /** The ids of the decided, real cards of the planned subtree. */
  cards: string[];
  /** The story numbers of the spec; absent when no spec was given, which skips the stories check. */
  stories?: number[];
  /** The numbers of archived tickets: known blockers that are not in the set. */
  archived?: number[];
};

const SET = "set";

export function cardsCited(tickets: Ticket[], cards: string[]): Failure[] {
  const cited = new Set(tickets.flatMap((t) => listOf(t.header.cites)));
  return cards
    .filter((id) => !cited.has(id))
    .map((id) => ({
      ticket: SET,
      check: "cards-cited",
      field: "cites",
      detail: `no ticket cites #${id}`,
    }));
}

export function storiesDelivered(tickets: Ticket[], stories: number[]): Failure[] {
  const out: Failure[] = [];
  const delivered = new Set(tickets.flatMap((t) => numbersOf(t.header.stories) ?? []));
  for (const n of stories) {
    if (!delivered.has(n)) {
      out.push({
        ticket: SET,
        check: "stories-delivered",
        field: "stories",
        detail: `no ticket delivers story ${n}`,
      });
    }
  }
  const known = new Set(stories);
  for (const t of tickets) {
    for (const n of numbersOf(t.header.stories) ?? []) {
      if (!known.has(n)) {
        out.push({
          ticket: SET,
          check: "stories-delivered",
          field: "stories",
          detail: `${t.name} lists story ${n}, which the spec lacks`,
        });
      }
    }
  }
  return out;
}

/** The strongly connected groups that form a cycle: more than one ticket, or one that names itself. */
function cycles(edges: Map<string, string[]>): string[][] {
  let counter = 0;
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const groups: string[][] = [];
  const visit = (v: string) => {
    index.set(v, counter);
    low.set(v, counter);
    counter++;
    stack.push(v);
    onStack.add(v);
    for (const w of edges.get(v) ?? []) {
      if (!index.has(w)) {
        visit(w);
        low.set(v, Math.min(low.get(v) as number, low.get(w) as number));
      } else if (onStack.has(w)) {
        low.set(v, Math.min(low.get(v) as number, index.get(w) as number));
      }
    }
    if (low.get(v) === index.get(v)) {
      const group: string[] = [];
      for (;;) {
        const w = stack.pop() as string;
        onStack.delete(w);
        group.push(w);
        if (w === v) break;
      }
      if (group.length > 1 || (edges.get(v) ?? []).includes(v)) groups.push(group.sort());
    }
  };
  for (const v of edges.keys()) if (!index.has(v)) visit(v);
  return groups.sort((a, b) => (a[0] as string).localeCompare(b[0] as string));
}

/** Only the ticket with a missing blocker and the tickets on a cycle are named. */
export function blockedBy(tickets: Ticket[], archived: number[] = []): Failure[] {
  const out: Failure[] = [];
  const byNumber = new Map<number, Ticket>();
  for (const t of tickets) {
    const n = ticketNumber(t.name);
    if (n !== undefined) byNumber.set(n, t);
  }
  const edges = new Map<string, string[]>();
  for (const t of tickets) {
    const targets: string[] = [];
    for (const n of numbersOf(t.header.blocked_by) ?? []) {
      const blocker = byNumber.get(n);
      if (blocker === undefined) {
        if (archived.includes(n)) continue;
        out.push({
          ticket: t.name,
          check: "blocked-by",
          field: "blocked_by",
          detail: `blocker ${n} is not a ticket in the set`,
        });
      } else targets.push(blocker.name);
    }
    edges.set(t.name, targets);
  }
  for (const group of cycles(edges)) {
    out.push({
      ticket: group.join(", "),
      check: "blocked-by",
      field: "blocked_by",
      detail: `these tickets block each other in a cycle`,
    });
  }
  return out;
}

export function setChecks(input: SetInput): Failure[] {
  return [
    ...cardsCited(input.tickets, input.cards),
    ...(input.stories === undefined ? [] : storiesDelivered(input.tickets, input.stories)),
    ...blockedBy(input.tickets, input.archived),
  ];
}
