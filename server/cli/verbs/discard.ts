// Drops a ghost with what only it held. See #agents-cli-propose and #map-ghost-carry.
import { planDiscard } from "../../map/accept";
import { Refused, register } from "../registry";

register({
  verb: "discard",
  summary: "Drop a proposed node, its ghost children and the ghosts only it held",
  positionals: [{ name: "id", kind: "id" }],
  run(call, io, ctx) {
    const id = call.positionals.id as string;
    const events = planDiscard(ctx.read().map, id);
    if (typeof events === "string") throw new Refused(events);
    ctx.map.write(events);
    io.out(`discarded ${events.map((e) => `#${e.id}`).join(", ")}`);
    return 0;
  },
});
