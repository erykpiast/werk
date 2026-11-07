// Searches the decided cards by their words. See #agents-cli-read.

import type { MapState, Node } from "../../map/fold";
import { Refused, register } from "../registry";

const STATUSES = ["decided", "open", "proto"];

/** The id and every card below it through refines links. */
function subtree(map: MapState, id: string): Set<string> {
  const ids = new Set([id]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const node of map.nodes.values()) {
      if (node.parent !== undefined && ids.has(node.parent) && !ids.has(node.id)) {
        ids.add(node.id);
        grew = true;
      }
    }
  }
  return ids;
}

/** The words of a card that a term can match: its own and the why-not of each real option. */
function wordsOf(map: MapState, node: Node): string[] {
  const words = [node.title, node.why, node.body];
  for (const link of map.links) {
    if (link.type !== "alternative_to" || link.to !== node.id) continue;
    const option = map.nodes.get(link.from);
    if (option?.kind === "option" && !option.ghost && option.whyNot !== undefined) {
      words.push(option.whyNot);
    }
  }
  return words;
}

/** The hits of every term in the words, or 0 when a term has none. */
function hits(patterns: RegExp[], words: string[]): number {
  let total = 0;
  for (const pattern of patterns) {
    let count = 0;
    for (const text of words) count += text.match(pattern)?.length ?? 0;
    if (count === 0) return 0;
    total += count;
  }
  return total;
}

register({
  verb: "search",
  summary: "Search cards by their words; with no term, list every decided card",
  rest: true,
  flags: [
    { name: "status", kind: "text" },
    { name: "under", kind: "id" },
  ],
  run(call, io, ctx) {
    const { map } = ctx.read();
    const terms = call.rest ?? [];
    const status = call.flags.status;
    if (status !== undefined && !STATUSES.includes(status)) {
      throw new Refused(`a status is one of ${STATUSES.join(", ")}`);
    }
    const under = call.flags.under;
    if (under !== undefined && !map.nodes.has(under)) throw new Refused(`no node ${under}`);
    const scope = under === undefined ? undefined : subtree(map, under);
    const patterns = terms.map((term) => {
      try {
        return new RegExp(term, "gi");
      } catch {
        throw new Refused(`the term ${JSON.stringify(term)} is not a valid pattern`);
      }
    });
    const wanted = status ?? (terms.length === 0 ? "decided" : undefined);
    const found: { node: Node; hits: number }[] = [];
    for (const node of map.nodes.values()) {
      if (node.kind !== "card" || node.ghost) continue;
      if (scope !== undefined && !scope.has(node.id)) continue;
      if (wanted !== undefined && node.status !== wanted) continue;
      if (terms.length === 0) found.push({ node, hits: 0 });
      else {
        const count = hits(patterns, wordsOf(map, node));
        if (count > 0) found.push({ node, hits: count });
      }
    }
    found.sort((a, b) => b.hits - a.hits);
    for (const { node } of found) {
      io.out(
        terms.length === 0
          ? `#${node.id} ${node.title}`
          : `#${node.id} ${node.status} ${node.title}`,
      );
    }
    return 0;
  },
});
