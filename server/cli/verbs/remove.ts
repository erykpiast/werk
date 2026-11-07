// Takes a card out of the map, with its subtree or with its children lifted. See #agents-cli-propose and #map-remove.
import { register } from "../registry";

register({
  verb: "remove",
  summary: "Take a real card or option out of the map; only the person runs it",
  personOnly: true,
  positionals: [{ name: "id", kind: "id" }],
  flags: [{ name: "reparent" }],
  run(call, io, ctx) {
    const id = call.positionals.id as string;
    const reparent = call.flags.reparent !== undefined;
    ctx.read();
    ctx.map.write([{ type: "removed", id, ...(reparent ? { reparent: true } : {}) }]);
    const after = ctx.map.read().map;
    const taken = [...(after.removals.get(id)?.taken ?? [])].map((t) => `#${t.node.id}`);
    io.out(`removed ${taken.join(", ")}`);
    return 0;
  },
});
