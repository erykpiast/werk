// The removal derivation: what a removal takes, and how a restore brings it back. See #map-remove and #map-restore.
// The fold keeps removed nodes, each removal's record and the links with an end out apart from the live
// map, so a read that knows nothing of removals sees none of them.
import { lastOptionRule } from "./decide";
import type { Link, MapState, Node, Removal, TakenNode } from "./fold";

/** The id of the removal that took a node, or undefined when the node is not out. */
export function removalOf(map: MapState, id: string): string | undefined {
  return map.outBy.get(id);
}

/** The words that say why a node is out and what brings it back. */
export function outMessage(map: MapState, id: string): string | undefined {
  const root = removalOf(map, id);
  if (root === undefined) return undefined;
  return id === root
    ? `#${id} is removed: restore #${id} to bring it back`
    : `#${id} went out with the removal of #${root}: restore #${root} to bring it back`;
}

/** The nodes a removal took, in the order the map held them. */
export function removedNodes(map: MapState, root: string): Node[] {
  return (map.removals.get(root)?.taken ?? []).map((t) => t.node);
}

/** A node of the live map, or one that is out. */
function anyNode(map: MapState, id: string): Node | undefined {
  const live = map.nodes.get(id);
  if (live) return live;
  const root = map.outBy.get(id);
  return root === undefined ? undefined : removedNodes(map, root).find((n) => n.id === id);
}

function children(map: MapState, id: string): string[] {
  return [...map.nodes.values()].filter((n) => n.parent === id).map((n) => n.id);
}

/** The cards below a card by refines links, the card first. A loop in the log ends the walk. */
function subtree(map: MapState, id: string): string[] {
  const found = [id];
  for (let i = 0; i < found.length; i++) {
    for (const child of children(map, found[i] as string)) {
      if (!found.includes(child)) found.push(child);
    }
  }
  return found;
}

/**
 * The ids a removal of a card takes: the cards, their options and excerpts, and the sources that
 * no remaining node cites. `cards` are the cards that go.
 */
function attached(map: MapState, cards: string[]): string[] {
  const going = new Set(cards);
  const extra: string[] = [];
  const sources: string[] = [];
  for (const link of map.links) {
    if (link.type === "alternative_to" && going.has(link.to)) extra.push(link.from);
    if (link.type === "supported_by" && going.has(link.from)) {
      const kind = map.nodes.get(link.to)?.kind;
      if (kind === "excerpt") extra.push(link.to);
      else if (kind === "source") sources.push(link.to);
    }
  }
  for (const source of sources) {
    const cited = map.links.some(
      (l) => l.type === "supported_by" && l.to === source && !going.has(l.from),
    );
    if (!cited) extra.push(source);
  }
  return extra;
}

/** The rule that a removal of the node breaks, or undefined. */
export function checkRemoval(map: MapState, id: string, reparent: boolean): string | undefined {
  const node = map.nodes.get(id);
  if (!node) return `unknown node ${id}`;
  if (node.ghost)
    return `#${id} is a proposed node, not a real one: discard it, a removal takes only a real node`;
  if (node.kind === "source" || node.kind === "excerpt") {
    return `#${id} is ${node.kind === "source" ? "a source" : "an excerpt"}: it goes with the card that cites it`;
  }
  if (node.kind === "card" && node.parent === undefined) {
    if (id === "what") return `#${id} is the top card and cannot be removed`;
    if (reparent && children(map, id).length > 0) {
      return `#${id} has no parent, so a card with no parent cannot be reparented: remove it without the reparent choice`;
    }
  }
  if (node.kind === "option") {
    const link = map.links.find((l) => l.type === "alternative_to" && l.from === id);
    if (link) return lastOptionRule(map, link.to, id);
  }
  return undefined;
}

/** Takes a removal out of the live map and records it. The caller has run `checkRemoval`. */
export function applyRemoval(map: MapState, id: string, reparent: boolean): void {
  const root = map.nodes.get(id) as Node;
  const direct = root.kind === "card" ? children(map, id) : [];
  const cards = root.kind !== "card" ? [] : reparent ? [id] : subtree(map, id);
  const ids = [...cards, ...attached(map, cards)];
  if (root.kind !== "card") ids.push(id);
  const lifted: Removal["lifted"] = [];
  if (reparent) {
    for (const child of direct) {
      const node = map.nodes.get(child) as Node;
      lifted.push({
        id: child,
        ...(node.parentAt === undefined ? {} : { parentAt: node.parentAt }),
      });
      node.parent = root.parent;
    }
  }
  const order = [...map.nodes.keys()];
  const taken: TakenNode[] = [];
  for (const key of order) {
    if (!ids.includes(key)) continue;
    const later = order.slice(order.indexOf(key) + 1).find((other) => !ids.includes(other));
    taken.push({
      node: map.nodes.get(key) as Node,
      ...(later === undefined ? {} : { before: later }),
    });
  }
  const out = new Set(taken.map((t) => t.node.id));
  for (const t of taken) {
    map.nodes.delete(t.node.id);
    map.outBy.set(t.node.id, id);
  }
  const waiting: Link[] = [];
  map.links = map.links.filter((link) => {
    const goes = out.has(link.from) || out.has(link.to);
    if (goes) waiting.push(link);
    return !goes;
  });
  map.outLinks.push(...waiting);
  map.removals.set(id, {
    id,
    taken,
    lifted,
    ...(reparent && root.parent !== undefined ? { liftedTo: root.parent } : {}),
  });
}

/** The rule that a restore breaks, or undefined. */
export function checkRestore(map: MapState, id: string): string | undefined {
  const root = removalOf(map, id);
  if (root === undefined) return `#${id} is not removed: nothing to restore`;
  if (root !== id)
    return `#${id} went out with the removal of #${root}: restore #${root}, which brings it back`;
  const removal = map.removals.get(id) as Removal;
  for (const t of removal.taken) {
    const parent = t.node.parent;
    if (parent === undefined || removal.taken.some((o) => o.node.id === parent)) continue;
    const parentRoot = removalOf(map, parent);
    if (parentRoot !== undefined) {
      return `#${t.node.id} sits under #${parent}, which is still out: restore #${parentRoot} first`;
    }
  }
  return undefined;
}

/** Brings back exactly what the removal took: its nodes, its lifted children and the links that wait. */
export function applyRestore(map: MapState, id: string): void {
  const removal = map.removals.get(id) as Removal;
  const entries = [...map.nodes.entries()];
  for (const t of removal.taken) {
    const at = t.before === undefined ? -1 : entries.findIndex(([key]) => key === t.before);
    const entry: [string, Node] = [t.node.id, t.node];
    if (at < 0) entries.push(entry);
    else entries.splice(at, 0, entry);
    map.outBy.delete(t.node.id);
  }
  map.nodes = new Map(entries);
  for (const lift of removal.lifted) {
    const node = anyNode(map, lift.id);
    if (!node || node.parent !== removal.liftedTo) continue;
    node.parent = id;
    if (lift.parentAt === undefined) delete node.parentAt;
    else node.parentAt = lift.parentAt;
  }
  map.removals.delete(id);
  const live: Link[] = [];
  const waiting: Link[] = [];
  for (const link of map.outLinks) {
    (map.nodes.has(link.from) && map.nodes.has(link.to) ? live : waiting).push(link);
  }
  map.outLinks = waiting;
  if (live.length > 0) {
    map.links = [...map.links, ...live].sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
  }
}
