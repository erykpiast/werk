// The tree rules, shared by every operation that sets a parent. See #map-tree.
import { type MapState, tick } from "./fold";

/** The chain of parents above a node, nearest first. A loop in the log ends the walk. */
export function ancestors(map: MapState, id: string): string[] {
  const chain: string[] = [];
  let parent = map.nodes.get(id)?.parent;
  while (parent !== undefined && !chain.includes(parent) && parent !== id) {
    chain.push(parent);
    parent = map.nodes.get(parent)?.parent;
  }
  return chain;
}

/** True when `other` is above or below `id` in the tree. */
export function inLineage(map: MapState, id: string, other: string): boolean {
  return ancestors(map, id).includes(other) || ancestors(map, other).includes(id);
}

/**
 * The rule broken by putting a node under a parent, or undefined. A node that is not in the map
 * yet is a ghost. The three refusals say which case holds.
 */
export function checkParent(map: MapState, id: string, parent: string): string | undefined {
  const target = map.nodes.get(parent);
  if (!target) return `unknown node ${parent}`;
  if (target.kind !== "card") return `${parent} is not a card`;
  if (id === parent || ancestors(map, parent).includes(id)) {
    return `loop: #${parent} sits below #${id}, so the move closes a loop`;
  }
  const node = map.nodes.get(id);
  if (node && !node.ghost && target.ghost) {
    return `real card under a ghost: #${id} is real and #${parent} is a proposed card nobody accepted`;
  }
  return undefined;
}

/** Sets the parent and removes each depends_on link that the new place turns into a lineage link. */
export function setParent(map: MapState, id: string, parent: string): void {
  const node = map.nodes.get(id);
  if (node) {
    node.parent = parent;
    node.parentAt = tick(map);
  }
  map.links = map.links.filter(
    (link) => link.type !== "depends_on" || !inLineage(map, link.from, link.to),
  );
}
