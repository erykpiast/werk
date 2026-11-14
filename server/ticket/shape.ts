// The shape of a ticket set: its longest blocked_by chain and the reach of each ticket that waits
// on another. See #plan-shape. A missing blocker and a cycle never throw: the set checks report them.

export type ShapeTicket = {
  number: number;
  blockedBy: number[];
};

export type Shape = {
  /** The longest blocked_by chain, from the ticket that waits on nothing to the last ticket. */
  chain: number[];
  /** For each ticket that waits on another, how many tickets wait on it directly or through others. */
  reach: Map<number, number>;
  /** Each shape problem in plain words. */
  problems: string[];
};

export const MAX_CHAIN = 6;
export const MIN_REACH_SET = 8;

/** The longest chain ending at each ticket; an edge that closes a cycle is skipped. */
function longestChain(tickets: ShapeTicket[]): number[] {
  const blockers = new Map(tickets.map((t) => [t.number, t.blockedBy]));
  const done = new Map<number, number[]>();
  const open = new Set<number>();
  const chainTo = (n: number): number[] => {
    const known = done.get(n);
    if (known) return known;
    open.add(n);
    let best: number[] = [];
    for (const b of blockers.get(n) ?? []) {
      if (!blockers.has(b) || open.has(b)) continue;
      const c = chainTo(b);
      if (c.length > best.length) best = c;
    }
    open.delete(n);
    const chain = [...best, n];
    done.set(n, chain);
    return chain;
  };
  let longest: number[] = [];
  for (const t of tickets) {
    const c = chainTo(t.number);
    if (c.length > longest.length) longest = c;
  }
  return longest;
}

/** How many tickets wait on each ticket, directly or through others. */
function reachOf(tickets: ShapeTicket[]): Map<number, number> {
  const waiters = new Map<number, number[]>();
  for (const t of tickets) {
    for (const b of new Set(t.blockedBy)) waiters.set(b, [...(waiters.get(b) ?? []), t.number]);
  }
  const reach = new Map<number, number>();
  for (const t of tickets) {
    if (t.blockedBy.length === 0) continue;
    const seen = new Set<number>();
    const queue = [t.number];
    for (let n = queue.pop(); n !== undefined; n = queue.pop()) {
      for (const w of waiters.get(n) ?? []) {
        if (w === t.number || seen.has(w)) continue;
        seen.add(w);
        queue.push(w);
      }
    }
    reach.set(t.number, seen.size);
  }
  return reach;
}

export function ticketShape(tickets: ShapeTicket[]): Shape {
  const chain = longestChain(tickets);
  const reach = reachOf(tickets);
  const problems: string[] = [];
  if (chain.length > MAX_CHAIN) {
    problems.push(
      `the blocked_by chain is ${chain.length} tickets long, more than ${MAX_CHAIN}: ${chain.map((n) => `#${n}`).join(" -> ")}`,
    );
  }
  if (tickets.length >= MIN_REACH_SET) {
    const others = tickets.length - 1;
    for (const [n, count] of reach) {
      if (count * 2 > others) {
        problems.push(
          `ticket #${n} holds back ${count} of the other ${others} tickets, more than half`,
        );
      }
    }
  }
  return { chain, reach, problems };
}
