// Waives the basis or the option fact of the decide check, with a written reason. See #map-contract.
import { register } from "../registry";

register({
  verb: "waive",
  summary: "Waive the basis or the option fact with a reason; the reason prints with the card",
  positionals: [{ name: "id", kind: "id" }],
  flags: [
    { name: "fact", kind: "text", required: true },
    { name: "reason", kind: "text", required: true },
  ],
  run(call, io, ctx) {
    const id = call.positionals.id as string;
    const fact = call.flags.fact as string;
    ctx.map.write([{ type: "waived", id, fact, reason: call.flags.reason as string }]);
    io.out(`#${id}: the ${fact} fact is waived`);
    return 0;
  },
});
