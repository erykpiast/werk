// Lists the open and proto cards of a subtree that carry no mark. See #agents-find and #agents-cli-read.

import type { MapState } from "../../map/fold";
import { isStale } from "../../map/marks";
import { isPaused, isPostponed } from "../../map/pause";
import { Refused, register } from "../registry";

const STATUSES = ["open", "proto"];

/** The id, then its descendants through refines links, breadth first. */
function breadthFirst(map: MapState, starts: string[]): string[] {
  const order = [...starts];
  const seen = new Set(order);
  for (let i = 0; i < order.length; i++) {
    for (const node of map.nodes.values()) {
      if (node.parent === order[i] && !seen.has(node.id)) {
        seen.add(node.id);
        order.push(node.id);
      }
    }
  }
  return order;
}

register({
  verb: "find",
  summary: "List the open and proto cards of a subtree that carry no mark, breadth first",
  positionals: [{ name: "id", kind: "id", optional: true }],
  flags: [{ name: "status", kind: "text" }],
  run(call, io, ctx) {
    const { map } = ctx.read();
    const status = call.flags.status;
    if (status !== undefined && !STATUSES.includes(status)) {
      throw new Refused(`a status is one of ${STATUSES.join(", ")}`);
    }
    const id = call.positionals.id;
    if (id !== undefined && !map.nodes.has(id)) throw new Refused(`no node ${id}`);
    const starts =
      id !== undefined
        ? [id]
        : [...map.nodes.values()]
            .filter((n) => n.kind === "card" && !n.ghost && n.parent === undefined)
            .map((n) => n.id);
    for (const cardId of breadthFirst(map, starts)) {
      const node = map.nodes.get(cardId);
      if (node === undefined || node.kind !== "card" || node.ghost) continue;
      if (!STATUSES.includes(node.status)) continue;
      if (status !== undefined && node.status !== status) continue;
      if (isStale(map, cardId) || isPaused(map, cardId) || isPostponed(map, cardId)) continue;
      io.out(`#${node.id} ${node.status} ${node.title}`);
    }
    return 0;
  },
});
