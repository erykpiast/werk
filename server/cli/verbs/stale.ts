// Lists the marked cards in fix order, then the waiting cards. See #agents-cli-review, #map-marks and #map-wait.

import { basisState } from "../../map/decide";
import type { MapState } from "../../map/fold";
import { fixOrder, staleMarks } from "../../map/marks";
import { pausedMarks } from "../../map/pause";
import { traceLines } from "../../map/trace";
import { waitingCards } from "../../map/waiting";
import { Refused, register } from "../registry";

const KINDS = ["stale", "paused", "waiting"];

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

register({
  verb: "stale",
  summary: "List stale and waiting cards in fix order, with each mark's trace and each basis",
  positionals: [{ name: "id", kind: "id", optional: true }],
  flags: [{ name: "kind", kind: "text" }],
  run(call, io, ctx) {
    const { map } = ctx.read();
    const kind = call.flags.kind;
    if (kind !== undefined && !KINDS.includes(kind)) {
      throw new Refused(`a kind is one of ${KINDS.join(", ")}`);
    }
    const id = call.positionals.id;
    if (id !== undefined && !map.nodes.has(id)) throw new Refused(`no node ${id}`);
    const scope = id === undefined ? undefined : subtree(map, id);
    const inScope = (card: string) => scope === undefined || scope.has(card);
    const lines: string[] = [];

    if (kind === undefined || kind === "stale") {
      const marks = staleMarks(map).filter((mark) => inScope(mark.card));
      for (const card of fixOrder(map, [...new Set(marks.map((mark) => mark.card))])) {
        lines.push(`stale #${card} ${map.nodes.get(card)?.title ?? ""}`);
        for (const mark of marks.filter((m) => m.card === card)) {
          lines.push(...traceLines(mark).map((line) => `  ${line}`));
        }
      }
    }
    if (kind === undefined || kind === "paused") {
      const marks = pausedMarks(map).filter((mark) => inScope(mark.card));
      for (const card of fixOrder(map, [...new Set(marks.map((mark) => mark.card))])) {
        lines.push(`paused #${card} ${map.nodes.get(card)?.title ?? ""}`);
        for (const mark of marks.filter((m) => m.card === card)) {
          lines.push(...traceLines(mark).map((line) => `  ${line}`));
        }
      }
    }
    if (kind === undefined || kind === "waiting") {
      for (const item of waitingCards(map).filter((w) => inScope(w.card))) {
        lines.push(`waiting #${item.card} ${map.nodes.get(item.card)?.title ?? ""}`);
        const basis = item.basis.map((t) => `#${t} (${basisState(map, t)})`).join(", ");
        lines.push(`  waits for ${basis}`);
      }
    }
    io.out(lines.length === 0 ? "nothing is marked" : lines.join("\n"));
    return 0;
  },
});
