// The plan scope of a subtree: the cards a plan reads in full, by tier. See #plan-scope and
// #plan-scope-built. The walk goes down and along depends_on, never to a parent.
import type { MapState } from "../map/fold";
import { isStale } from "../map/marks";
import { isPostponed } from "../map/pause";

export type ScopeCard = {
  id: string;
  /** 1 for the subtree and the cards it links, 2 for the rest of the scope. */
  tier: 1 | 2;
  /** A done ticket cites the card at its current version. */
  built: boolean;
};

export type PlanScope = {
  /** The first tier, then the second tier, each in the order the walk found it. */
  scope: ScopeCard[];
  /** The open or proto first-tier cards. A postponed card is left out and is no blocker. */
  blockers: string[];
};

/** A ticket in the done column, with the version of each card it recorded at its plan. */
export type DoneTicket = { cards?: Record<string, number> };

const CARD_ID = /#([a-z0-9][a-z0-9_:/.-]*)/gi;

/** The card ids that a text writes as `#id`, trailing punctuation dropped. */
function writtenIds(text: string): string[] {
  return [...text.matchAll(CARD_ID)].map((match) => (match[1] as string).replace(/[.:/-]+$/, ""));
}

/**
 * The plan scope of `subtree`. `versions` holds the current version of each card, and a card
 * absent from it has version 0. Only a decided, real, unmarked card comes in; the walk stops at an
 * open, proto, stale or postponed card. A built card comes in, and the walk goes no further from it
 * unless it belongs to the subtree.
 */
export function planScope(
  map: MapState,
  done: DoneTicket[],
  versions: Map<string, number>,
  subtree: string,
): PlanScope {
  const children = new Map<string, string[]>();
  const needs = new Map<string, string[]>();
  for (const node of map.nodes.values()) {
    if (node.kind !== "card" || node.ghost || node.parent === undefined) continue;
    children.set(node.parent, [...(children.get(node.parent) ?? []), node.id]);
  }
  for (const link of map.links) {
    if (link.type === "depends_on")
      needs.set(link.from, [...(needs.get(link.from) ?? []), link.to]);
  }

  const built = (id: string) =>
    done.some(
      (ticket) => ticket.cards?.[id] !== undefined && ticket.cards[id] === (versions.get(id) ?? 0),
    );

  const tiers = new Map<string, 1 | 2>();
  const blockers = new Set<string>();
  const left = new Set<string>();

  /** Admits one card at a tier. Returns true when it came in and is new. */
  const admit = (id: string, tier: 1 | 2): boolean => {
    if (tiers.has(id) || left.has(id)) return false;
    const node = map.nodes.get(id);
    if (node === undefined || node.kind !== "card" || node.ghost) return false;
    if (isPostponed(map, id)) {
      left.add(id);
      return false;
    }
    if (node.status !== "decided") {
      left.add(id);
      if (tier === 1 && (node.status === "open" || node.status === "proto")) blockers.add(id);
      return false;
    }
    if (isStale(map, id)) {
      left.add(id);
      return false;
    }
    tiers.set(id, tier);
    return true;
  };

  // First tier: the subtree and everything below it, then what those cards link.
  const members: string[] = [];
  const stack = [subtree];
  while (stack.length > 0) {
    const id = stack.pop() as string;
    if (!admit(id, 1)) continue;
    members.push(id);
    stack.push(...(children.get(id) ?? []).toReversed());
  }
  for (const id of members) {
    const node = map.nodes.get(id);
    const linked = [
      ...(needs.get(id) ?? []),
      ...writtenIds(`${node?.title ?? ""}\n${node?.why ?? ""}\n${node?.body ?? ""}`),
    ];
    for (const target of linked) admit(target, 1);
  }

  // Second tier: below and behind every card that came in, stopping at a built card.
  const subtreeCards = new Set(members);
  const queue = [...tiers.keys()].filter((id) => !subtreeCards.has(id) && !built(id));
  while (queue.length > 0) {
    const id = queue.shift() as string;
    for (const next of [...(needs.get(id) ?? []), ...(children.get(id) ?? [])]) {
      if (admit(next, 2) && !built(next)) queue.push(next);
    }
  }

  const scope = [...tiers]
    .map(([id, tier]) => ({ id, tier, built: built(id) }))
    .sort((a, b) => a.tier - b.tier);
  return { scope, blockers: [...blockers] };
}
