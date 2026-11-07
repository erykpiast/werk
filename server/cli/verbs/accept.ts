// Makes a ghost real, with its ghost parents and attachments. See #agents-cli-propose and #map-ghost-carry.
import { planAccept } from "../../map/accept";
import { Refused, register } from "../registry";

register({
  verb: "accept",
  summary: "Make a proposed node real; only the person runs it",
  personOnly: true,
  positionals: [{ name: "id", kind: "id" }],
  run(call, io, ctx) {
    const id = call.positionals.id as string;
    const events = planAccept(ctx.read().map, id);
    if (typeof events === "string") throw new Refused(events);
    ctx.map.write(events);
    io.out(`accepted ${events.map((e) => `#${e.id}`).join(", ")}`);
    return 0;
  },
});
