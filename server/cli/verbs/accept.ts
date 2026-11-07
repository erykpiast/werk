// Makes a ghost real, or commits a pending change, with its ghost parents and attachments.
// See #agents-cli-propose, #map-ghost-carry and #map-frozen. An amend that marks cards starts a
// reviewer in the background (#map-review-start).
import { runAccept } from "../../agent/accept-run";
import { Refused, register } from "../registry";

register({
  verb: "accept",
  summary: "Make a proposed node real or commit a pending change; only the person runs it",
  personOnly: true,
  positionals: [{ name: "id", kind: "id" }],
  run(call, io, ctx) {
    ctx.read();
    const result = runAccept(ctx.map, call.positionals.id as string);
    if (typeof result === "string") throw new Refused(result);
    io.out(`accepted ${result.ids.map((id) => `#${id}`).join(", ")}`);
    for (const card of result.marked)
      io.out(`  #${card} is stale: review it with werk show ${card}`);
    return 0;
  },
});
