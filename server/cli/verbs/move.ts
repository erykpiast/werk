// Moves a card under another parent. See #agents-cli-write and #map-tree.
import { register } from "../registry";

register({
  verb: "move",
  summary: "Move a card under another parent",
  positionals: [{ name: "id", kind: "id" }],
  flags: [{ name: "parent", kind: "id", required: true }],
  run(call, io, ctx) {
    const id = call.positionals.id as string;
    const parent = call.flags.parent as string;
    ctx.map.write([{ type: "moved", id, parent }]);
    io.out(`#${id} is under #${parent}`);
    return 0;
  },
});
