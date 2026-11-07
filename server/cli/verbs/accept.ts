// Makes a ghost real, or commits a pending change, with its ghost parents and attachments.
// See #agents-cli-propose, #map-ghost-carry and #map-frozen.
import { planAccept } from "../../map/accept";
import { staleMarks } from "../../map/marks";
import { Refused, register } from "../registry";

register({
  verb: "accept",
  summary: "Make a proposed node real or commit a pending change; only the person runs it",
  personOnly: true,
  positionals: [{ name: "id", kind: "id" }],
  run(call, io, ctx) {
    const id = call.positionals.id as string;
    const events = planAccept(ctx.read().map, id);
    if (typeof events === "string") throw new Refused(events);
    ctx.map.write(events);
    const ids = [...new Set(events.map((e) => `#${e.id}`))];
    io.out(`accepted ${ids.join(", ")}`);
    const marked = staleMarks(ctx.map.read().map).filter(
      (mark) => mark.origin === id && mark.reason === "amended",
    );
    for (const mark of marked)
      io.out(`  #${mark.card} is stale: review it with werk show ${mark.card}`);
    return 0;
  },
});
