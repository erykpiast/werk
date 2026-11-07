// The waiting derivation, never written. See #map-wait and #map-contract.
// A card waits while it is not decided, carries no stale mark, and stands on an open, proto or stale basis.
import { basisOf, basisState } from "./decide";
import type { MapState } from "./fold";
import { isStale } from "./marks";
import { isPaused } from "./pause";

/** The basis ids of a card that do not hold: open, proto or stale, or gone. */
export function failingBasis(map: MapState, id: string): string[] {
  const node = map.nodes.get(id);
  if (!node) return [];
  return basisOf(map, node).filter((target) => basisState(map, target) !== "decided");
}

export type Waiting = { card: string; basis: string[] };

/** The cards that wait, in map order, each with the basis it waits for. */
export function waitingCards(map: MapState): Waiting[] {
  const waiting: Waiting[] = [];
  for (const node of map.nodes.values()) {
    if (node.kind !== "card" || node.ghost || node.status === "decided") continue;
    if (isStale(map, node.id) || isPaused(map, node.id)) continue;
    const basis = failingBasis(map, node.id);
    if (basis.length > 0) waiting.push({ card: node.id, basis });
  }
  return waiting;
}
