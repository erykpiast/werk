// Changes the status of a card. See #agents-cli-review and #map-contract.
// A move to decided runs the decide check and lists every missing fact with its fix.
import { register } from "../registry";

register({
  verb: "status",
  summary: "Move a card to decided, open or proto; decided runs the four-fact check",
  positionals: [
    { name: "id", kind: "id" },
    { name: "status", kind: "text" },
  ],
  run(call, io, ctx) {
    const { id, status } = call.positionals as { id: string; status: string };
    ctx.map.write([{ type: "status_set", id, status }]);
    io.out(`#${id} is ${status}`);
    return 0;
  },
});
