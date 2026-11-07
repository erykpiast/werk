// The postponed and paused marks of the map, derived from the log and never written. See #map-paused.
// A postponed card pauses every card downstream, at any distance, over depends_on and refines.
import type { Change, MapState, Node } from "./fold";
import type { MarkLink } from "./marks";

export type PausedMark = {
  kind: "paused";
  /** The paused card. */
  card: string;
  /** The postponed card the pause comes from. */
  origin: string;
  reason: "postponed";
  why: string;
  date: string;
  /** The clock tick of the postponement. */
  at: number;
  /** The cards between the origin and this card, nearest the origin first. */
  via: string[];
  /** The type of the link of the last hop, the one that reaches this card. */
  lastHop: MarkLink["type"];
};

function isLiveCard(node: Node | undefined): node is Node {
  return node !== undefined && node.kind === "card" && !node.ghost;
}

/** The tick from which a link of a card exists: a ghost's links start when it is accepted. */
function since(node: Node, at: number | undefined): number {
  return Math.max(at ?? 0, node.liveAt ?? 0);
}

/**
 * The postponement that is in force on each postponed card: its last change, while the card is not
 * decided. Deciding it again or a later reopen with another reason ends it. See #map-reopen.
 */
export function postponements(map: MapState): Change[] {
  const last = new Map<string, Change>();
  for (const change of map.changes) last.set(change.id, change);
  return [...last.values()].filter((change) => {
    const node = map.nodes.get(change.id);
    return change.reason === "postponed" && isLiveCard(node) && node.status !== "decided";
  });
}

export function isPostponed(map: MapState, id: string): boolean {
  return postponements(map).some((change) => change.id === id);
}

/** The cards one hop downstream of `id` through links older than the postponement. */
function downstream(
  map: MapState,
  id: string,
  change: Change,
): { card: Node; type: MarkLink["type"] }[] {
  const found: { card: Node; type: MarkLink["type"] }[] = [];
  for (const link of map.links) {
    if (link.type !== "depends_on" || link.to !== id) continue;
    const node = map.nodes.get(link.from);
    if (isLiveCard(node) && since(node, link.at) < change.at) {
      found.push({ card: node, type: "depends_on" });
    }
  }
  for (const node of map.nodes.values()) {
    if (node.parent === id && isLiveCard(node) && since(node, node.parentAt) < change.at) {
      found.push({ card: node, type: "refines" });
    }
  }
  return found;
}

function pausesOf(map: MapState, change: Change): PausedMark[] {
  const marks: PausedMark[] = [];
  const reached = new Set([change.id]);
  let frontier: { id: string; via: string[] }[] = [{ id: change.id, via: [] }];
  while (frontier.length > 0) {
    const next: { id: string; via: string[] }[] = [];
    for (const { id, via } of frontier) {
      for (const { card, type } of downstream(map, id, change)) {
        if (reached.has(card.id)) continue;
        reached.add(card.id);
        marks.push({
          kind: "paused",
          card: card.id,
          origin: change.id,
          reason: "postponed",
          why: change.why,
          date: change.date,
          at: change.at,
          via,
          lastHop: type,
        });
        next.push({ id: card.id, via: [...via, card.id] });
      }
    }
    frontier = next;
  }
  return marks;
}

/** Every paused mark of the map, postponement by postponement. */
export function pausedMarks(map: MapState): PausedMark[] {
  return postponements(map).flatMap((change) => pausesOf(map, change));
}

/** The paused marks of one card. */
export function pausedOf(map: MapState, id: string): PausedMark[] {
  return pausedMarks(map).filter((mark) => mark.card === id);
}

export function isPaused(map: MapState, id: string): boolean {
  return pausedOf(map, id).length > 0;
}
