// Brings back exactly what one removal took. See #agents-cli-propose and #map-restore.
import { register } from "../registry";

register({
  verb: "restore",
  summary: "Undo one removal: bring back what it took, with its links",
  positionals: [{ name: "id", kind: "id" }],
  run(call, io, ctx) {
    const id = call.positionals.id as string;
    const before = ctx.read().map.removals.get(id)?.taken ?? [];
    ctx.map.write([{ type: "restored", id }]);
    io.out(`restored ${before.map((t) => `#${t.node.id}`).join(", ")}`);
    return 0;
  },
});
