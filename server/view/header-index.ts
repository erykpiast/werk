// The header index: one small read of the map for the breadcrumbs, the counts and the search.
// See #ui-header-index. It lists each real node in map order, with no body, and leaves ghosts out.
import type { MapState } from "../map/fold";
import { staleMarks } from "../map/marks";
import { postponements } from "../map/pause";
import { type Rollup, rollups } from "../map/rollup";

export type IndexNode = {
  id: string;
  kind: string;
  title: string;
  /** The reason of a card or option, the empty text for a source and an excerpt. */
  why: string;
  /** A source's finding, the empty text for any other kind. */
  finding: string;
  /** A card's status. Any other kind has none. */
  status: string;
  stale: boolean;
  postponed: boolean;
  parent?: string;
};

export type HeaderIndex = {
  nodes: IndexNode[];
  /** The rollup of every card, by id: the counts of the card's refines subtree. */
  counts: Record<string, Rollup>;
};

export function headerIndex(map: MapState): HeaderIndex {
  const stale = new Set(staleMarks(map).map((mark) => mark.card));
  const postponed = new Set(postponements(map).map((change) => change.id));
  const nodes: IndexNode[] = [];
  for (const node of map.nodes.values()) {
    if (node.ghost) continue;
    const card = node.kind === "card";
    nodes.push({
      id: node.id,
      kind: node.kind,
      title: node.title,
      why: node.why ?? "",
      finding: node.finding ?? "",
      status: card ? node.status : "",
      stale: card && stale.has(node.id),
      postponed: card && postponed.has(node.id),
      ...(node.parent === undefined ? {} : { parent: node.parent }),
    });
  }
  return { nodes, counts: Object.fromEntries(rollups(map)) };
}
