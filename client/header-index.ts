// The header's pure logic over the index: the path, the counts and the search.
// See #ui-crumbs, #ui-counts and #ui-search.
import type { Rollup } from "../server/map/rollup";
import type { HeaderIndex, IndexNode } from "../server/view/header-index";

export type { HeaderIndex, IndexNode };

export type Segment = { kind: "home" } | { kind: "card"; id: string; title: string };

/** The path from Home to the card. A card the index does not hold ends the path under its id. */
export function pathTo(nodes: IndexNode[], id: string | undefined): Segment[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const cards: Segment[] = [];
  const seen = new Set<string>();
  let at = id === undefined ? undefined : byId.get(id);
  while (at && !seen.has(at.id)) {
    seen.add(at.id);
    cards.unshift({ kind: "card", id: at.id, title: at.title });
    at = at.parent === undefined ? undefined : byId.get(at.parent);
  }
  if (cards.length === 0 && id !== undefined) cards.push({ kind: "card", id, title: id });
  return [{ kind: "home" }, ...cards];
}

/** The segments the line shows: the last two, a third on a wide pane, and whether an ellipsis leads. */
export function visibleSegments(
  path: Segment[],
  wide: boolean,
): { shown: Segment[]; hidden: boolean } {
  const keep = wide ? 3 : 2;
  return { shown: path.slice(-keep), hidden: path.length > keep };
}

export const MAX_RESULTS = 12;

/** The nodes a typed query opens, in the order the header lists them. */
export function search(nodes: IndexNode[], query: string): IndexNode[] {
  const typed = query.trim().toLowerCase();
  if (typed.startsWith("#")) {
    const id = typed.slice(1);
    if (id === "") return [];
    const tier = (node: IndexNode) => {
      const own = node.id.toLowerCase();
      return own === id ? 0 : own.startsWith(id) ? 1 : own.includes(id) ? 2 : 3;
    };
    return nodes
      .map((node, order) => ({ node, order, tier: tier(node) }))
      .filter((row) => row.tier < 3)
      .sort((a, b) => a.tier - b.tier || a.order - b.order)
      .slice(0, MAX_RESULTS)
      .map((row) => row.node);
  }
  if (typed === "") return [];
  return nodes
    .filter((node) =>
      [node.id, node.title, node.why, node.finding].some((text) =>
        text.toLowerCase().includes(typed),
      ),
    )
    .slice(0, MAX_RESULTS);
}

export type Count = {
  key: "cards" | "open" | "proto" | "decided" | "unchallenged" | "stale" | "postponed";
  n: number;
  /** The hover title of the bare number. */
  title: string;
};

/** The counts in the order of the header strip: the total, the dots, then the rings. Zeros are left out. */
export function countsOf(r: Rollup | undefined): Count[] {
  if (!r || r.cards === 0) return [];
  const rows: Count[] = [
    { key: "cards", n: r.cards, title: "cards in this card and everything below it" },
    { key: "open", n: r.open, title: "open" },
    { key: "proto", n: r.proto, title: "proto" },
    { key: "decided", n: r.decided, title: "decided" },
    {
      key: "unchallenged",
      n: r.unchallenged,
      title: `unchallenged: ${r.unchallenged} of ${r.decided} decided cards, decided with no option weighed`,
    },
    { key: "stale", n: r.stale, title: "stale: a card they rest on changed" },
    {
      key: "postponed",
      n: r.postponed + r.paused,
      title: "postponed or paused: the work waits and the content still holds",
    },
  ];
  return rows.filter((row) => row.n > 0);
}
