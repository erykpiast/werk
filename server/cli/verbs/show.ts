// Prints one card. See #agents-cli-read.
import type { MapState, Node } from "../../map/fold";
import { Refused, register } from "../registry";

/** The first real card that refines no other: the top card that the map holds first. */
export function firstCard(map: MapState): Node | undefined {
  for (const node of map.nodes.values()) {
    if (node.kind === "card" && !node.ghost && node.parent === undefined) return node;
  }
  return undefined;
}

export function formatCard(node: Node): string {
  const lines = [
    `#${node.id} ${node.title}`,
    `status: ${node.ghost ? "proposed" : node.status}`,
    `why: ${node.why}`,
  ];
  if (node.body !== "") lines.push("", node.body);
  return lines.join("\n");
}

register({
  verb: "show",
  summary: "Print one card; with no id, the first real card that refines no other",
  positionals: [{ name: "id", kind: "id", optional: true }],
  run(call, io, ctx) {
    const { map } = ctx.read();
    const id = call.positionals.id;
    const node = id === undefined ? firstCard(map) : map.nodes.get(id);
    if (!node) throw new Refused(id === undefined ? "the map has no card" : `no node ${id}`);
    io.out(formatCard(node));
    return 0;
  },
});
