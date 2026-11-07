// The stale marks of the map, derived from the log and never written. See #map-marks and #map-review-confirm.
// A card is stale when a card it depends on, or its parent, was reopened as invalidated or rejected
// after the link existed, and the card has had no confirm since.
import type { Change, MapState, Node } from "./fold";

/** The link a mark passed over: a depends_on link with its reason, or the refines link to the parent. */
export type MarkLink = { type: "depends_on" | "refines"; from: string; to: string; why: string };

export type StaleMark = {
  kind: "stale";
  /** The marked card. */
  card: string;
  /** The changed card the mark comes from. */
  origin: string;
  reason: Change["reason"];
  why: string;
  date: string;
  /** The clock tick of the change. */
  at: number;
  link: MarkLink;
};

function isLiveCard(node: Node | undefined): node is Node {
  return node !== undefined && node.kind === "card" && !node.ghost;
}

/** The tick from which a link of a card exists: a ghost's links start when it is accepted. */
export function linkTime(node: Node, at: number | undefined): number {
  return Math.max(at ?? 0, node.liveAt ?? 0);
}

function marksOfChange(map: MapState, change: Change): StaleMark[] {
  const marks: StaleMark[] = [];
  const add = (node: Node, linkAt: number | undefined, link: MarkLink) => {
    if (!isLiveCard(node)) return;
    if (linkTime(node, linkAt) >= change.at || (node.confirmedAt ?? 0) > change.at) return;
    marks.push({
      kind: "stale",
      card: node.id,
      origin: change.id,
      reason: change.reason,
      why: change.why,
      date: change.date,
      at: change.at,
      link,
    });
  };
  for (const link of map.links) {
    if (link.type !== "depends_on" || link.to !== change.id) continue;
    const node = map.nodes.get(link.from);
    if (node)
      add(node, link.at, { type: "depends_on", from: link.from, to: link.to, why: link.why });
  }
  for (const node of map.nodes.values()) {
    if (node.parent === change.id) {
      add(node, node.parentAt, { type: "refines", from: node.id, to: change.id, why: "" });
    }
  }
  return marks;
}

/** Every stale mark of the map, change by change in the order the changes were made. */
export function staleMarks(map: MapState): StaleMark[] {
  return map.changes
    .filter((change) => change.reason !== "postponed")
    .flatMap((change) => marksOfChange(map, change));
}

/** The stale marks of one card, oldest change first. */
export function marksOf(map: MapState, id: string): StaleMark[] {
  return staleMarks(map).filter((mark) => mark.card === id);
}

export function isStale(map: MapState, id: string): boolean {
  return marksOf(map, id).length > 0;
}

/**
 * The ids in fix order: a card comes after the marked cards it depends on or sits under,
 * so no card is fixed against a basis that is still wrong. Ties keep the order of `ids`.
 */
export function fixOrder(map: MapState, ids: string[]): string[] {
  const marked = new Set(ids);
  const needs = (id: string): string[] => {
    const node = map.nodes.get(id);
    const targets = map.links
      .filter((link) => link.type === "depends_on" && link.from === id)
      .map((link) => link.to);
    if (node?.parent !== undefined) targets.push(node.parent);
    return targets.filter((target) => target !== id && marked.has(target));
  };
  const ordered: string[] = [];
  const placed = new Set<string>();
  let rest = [...ids];
  while (rest.length > 0) {
    const ready = rest.filter((id) => needs(id).every((target) => placed.has(target)));
    // A loop in the links cannot be ordered: keep the remaining ids as they stand.
    const next = ready.length > 0 ? ready : rest;
    for (const id of next) {
      ordered.push(id);
      placed.add(id);
    }
    rest = rest.filter((id) => !placed.has(id));
  }
  return ordered;
}
