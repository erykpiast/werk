// The rollup of a card: counts over the cards of its refines subtree. See #map-rollup and #map-finished.
// Ghosts are left out. The card itself is not counted, only the cards below it.
import type { MapState } from "./fold";
import { staleMarks } from "./marks";
import { pausedMarks, postponements } from "./pause";

export type Rollup = {
  cards: number;
  open: number;
  proto: number;
  decided: number;
  /** Decided cards that the person decides and whose author stated that no option was weighed. */
  unchallenged: number;
  /** Cards that carry a stale mark. */
  stale: number;
  /** Postponed cards, leaving out a card that is also stale. */
  postponed: number;
  /** Cards that a postponement pauses, leaving out a card that is also stale. */
  paused: number;
};

/** The rollup of every card, from one derivation of the marks. */
export function rollups(map: MapState): Map<string, Rollup> {
  const of = rollupOf(map);
  const out = new Map<string, Rollup>();
  for (const node of map.nodes.values()) {
    if (node.kind === "card" && !node.ghost) out.set(node.id, of(node.id));
  }
  return out;
}

export function rollup(map: MapState, id: string): Rollup {
  return rollupOf(map)(id);
}

function rollupOf(map: MapState): (id: string) => Rollup {
  const children = new Map<string, string[]>();
  for (const node of map.nodes.values()) {
    if (node.kind !== "card" || node.ghost || node.parent === undefined) continue;
    children.set(node.parent, [...(children.get(node.parent) ?? []), node.id]);
  }
  const marked = new Set(staleMarks(map).map((mark) => mark.card));
  const postponed = new Set(postponements(map).map((change) => change.id));
  const paused = new Set(pausedMarks(map).map((mark) => mark.card));
  return (id) => countBelow(map, id, children, { marked, postponed, paused });
}

function countBelow(
  map: MapState,
  id: string,
  children: Map<string, string[]>,
  sets: { marked: Set<string>; postponed: Set<string>; paused: Set<string> },
): Rollup {
  const { marked, postponed, paused } = sets;
  const counts: Rollup = {
    cards: 0,
    open: 0,
    proto: 0,
    decided: 0,
    unchallenged: 0,
    stale: 0,
    postponed: 0,
    paused: 0,
  };
  const seen = new Set([id]);
  const stack = [...(children.get(id) ?? [])];
  while (stack.length > 0) {
    const next = stack.pop() as string;
    if (seen.has(next)) continue;
    seen.add(next);
    const node = map.nodes.get(next);
    if (!node) continue;
    counts.cards++;
    if (marked.has(next)) counts.stale++;
    else if (postponed.has(next)) counts.postponed++;
    else if (paused.has(next)) counts.paused++;
    if (node.status === "open") counts.open++;
    else if (node.status === "proto") counts.proto++;
    else if (node.status === "decided") {
      counts.decided++;
      if (node.who === "you" && node.unchallenged !== undefined) counts.unchallenged++;
    }
    stack.push(...(children.get(next) ?? []));
  }
  return counts;
}

/** The rollup as the one line the command line prints: the card count, then only the counts above zero. */
export function formatRollup(r: Rollup): string {
  const statuses = [
    [r.open, "open"],
    [r.proto, "proto"],
    [r.decided, "decided"],
  ] as const;
  const marks = [
    [r.unchallenged, "unchallenged"],
    [r.stale, "stale"],
    [r.postponed, "postponed"],
    [r.paused, "paused"],
  ] as const;
  const part = (pairs: readonly (readonly [number, string])[]) =>
    pairs.filter(([n]) => n > 0).map(([n, word]) => `${n} ${word}`);
  const head = part(statuses).join(", ");
  const tail = part(marks).join(", ");
  return [`${r.cards} cards${head === "" ? "" : `: ${head}`}`, tail]
    .filter((x) => x !== "")
    .join("; ");
}
