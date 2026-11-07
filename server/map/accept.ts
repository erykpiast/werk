// The accept and discard operations: which nodes a click on a ghost takes along, and in what order.
// See #map-ghost-carry. The verbs, the page and the reviewer call these and write the events.
import type { Event, MapState, Node } from "./fold";

function ghost(map: MapState, id: string): Node | undefined {
  const node = map.nodes.get(id);
  return node?.ghost ? node : undefined;
}

/** The ghost options, sources and excerpts that the cards attach by alternative_to and supported_by. */
function attachments(map: MapState, cards: string[]): string[] {
  const ids: string[] = [];
  for (const link of map.links) {
    const optionOrSource =
      link.type === "alternative_to"
        ? link.from
        : link.type === "supported_by"
          ? link.to
          : undefined;
    const card = link.type === "alternative_to" ? link.to : link.from;
    if (optionOrSource === undefined || !cards.includes(card)) continue;
    if (ghost(map, optionOrSource) && !ids.includes(optionOrSource)) ids.push(optionOrSource);
  }
  return ids;
}

/** The refines ghost ancestors of a card up to the first real card, highest first, then the card. */
function ghostChain(map: MapState, id: string): string[] {
  const chain = [id];
  let parent = map.nodes.get(id)?.parent;
  while (parent !== undefined && ghost(map, parent) && !chain.includes(parent)) {
    chain.unshift(parent);
    parent = map.nodes.get(parent)?.parent;
  }
  return chain;
}

/** Today's date as YYYY-MM-DD, the date that a trace of an amend shows. */
function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * The events that commit a pending change. A removal is the events of the person's own removal, so a
 * restore undoes it the same way; a change of words is the one accept event, which is the amend.
 */
function proposalAccept(node: Node, date: string): Event[] {
  const removal = node.pending?.removal;
  if (removal === undefined) return [{ type: "proposal_accepted", id: node.id, date }];
  return [
    { type: "proposal_discarded", id: node.id },
    { type: "removed", id: node.id, ...(removal.reparent ? { reparent: true } : {}) },
  ];
}

/**
 * The accepted events for a ghost, a parent before its child, the events of a pending change on a
 * real node, or the rule that refuses the accept.
 */
export function planAccept(map: MapState, id: string, date: string = today()): Event[] | string {
  const node = map.nodes.get(id);
  if (!node) return `unknown node ${id}`;
  if (!node.ghost && node.pending !== undefined) return proposalAccept(node, date);
  if (!node.ghost)
    return `#${id} is not a proposed node and has no pending change: only a ghost or a pending change is accepted`;
  const cards = node.kind === "card" ? ghostChain(map, id) : [];
  const ids = node.kind === "card" ? cards : [id];
  for (const extra of attachments(map, cards)) if (!ids.includes(extra)) ids.push(extra);
  return ids.map((each) => ({ type: "accepted", id: each }));
}

/** The ghost descendants of a card, deepest last. */
function descendants(map: MapState, id: string): string[] {
  const found: string[] = [];
  for (const node of map.nodes.values()) {
    if (node.parent === id && node.ghost) found.push(node.id, ...descendants(map, node.id));
  }
  return found;
}

/**
 * The discarded events for a ghost, a child before its parent, or the rule that refuses the discard.
 * A source goes only when no card that stays cites it.
 */
export function planDiscard(map: MapState, id: string): Event[] | string {
  const node = map.nodes.get(id);
  if (!node) return `unknown node ${id}`;
  if (!node.ghost && node.pending !== undefined) return [{ type: "proposal_discarded", id }];
  if (!node.ghost) {
    return `#${id} is real and has no pending change: a discard drops only a ghost or a pending change`;
  }
  const cards = node.kind === "card" ? [id, ...descendants(map, id)] : [];
  const ids: string[] = [];
  for (const card of cards.reverse()) {
    for (const extra of attachments(map, [card])) {
      const isSource = map.nodes.get(extra)?.kind === "source";
      if (!isSource && !ids.includes(extra)) ids.push(extra);
    }
    ids.push(card);
  }
  if (node.kind !== "card") ids.push(id);
  const dropping = new Set(ids);
  for (const extra of attachments(map, cards)) {
    if (map.nodes.get(extra)?.kind !== "source") continue;
    const cited = map.links.some(
      (link) => link.type === "supported_by" && link.to === extra && !dropping.has(link.from),
    );
    if (!cited) ids.push(extra);
  }
  return ids.map((each) => ({ type: "discarded", id: each }));
}
