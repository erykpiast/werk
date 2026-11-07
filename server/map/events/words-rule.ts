// The rule that both word-changing events share. See #agents-cli-write, #map-ghost and #map-frozen.
import type { MapState } from "../fold";

/** The rule that a change to a node's words breaks, or undefined when the words may change in place. */
export function wordsRule(map: MapState, id: unknown): string | undefined {
  if (typeof id !== "string" || id === "") return "a change of words needs a card id";
  const node = map.nodes.get(id);
  if (!node) return `unknown node ${id}`;
  if (node.kind === "excerpt") {
    return `#${id} is an excerpt and its words never change: discard it and quote again`;
  }
  if (node.ghost) {
    return `#${id} is a proposed ghost and its words are frozen: discard it and propose it again with the new words`;
  }
  if (node.kind !== "card") return `#${id} is not a card`;
  if (node.pending !== undefined) {
    return `#${id} has a pending change: the person accepts or discards it before the words change`;
  }
  if (node.status === "decided") {
    return `#${id} is decided and its words are frozen: stage the change as a proposal that the person accepts`;
  }
  return undefined;
}
