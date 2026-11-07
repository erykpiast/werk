// Takes a card out of the map, with its subtree or with its children lifted. See #agents-cli-propose and #map-remove.
// The person's removal takes effect at once. An agent's removal is staged for the person to accept.
import { PERSON_ACTOR } from "../args";
import { register } from "../registry";

register({
  verb: "remove",
  summary: "Take a real card or option out of the map; an agent's call stages it for the person",
  positionals: [{ name: "id", kind: "id" }],
  flags: [{ name: "reparent" }],
  run(call, io, ctx) {
    const id = call.positionals.id as string;
    const reparent = call.flags.reparent !== undefined;
    const flag = reparent ? { reparent: true } : {};
    ctx.read();
    if (call.actor !== PERSON_ACTOR) {
      ctx.map.write([{ type: "removal_proposed", id, ...flag }]);
      io.out(`#${id} removal is proposed: it waits for the person to accept or discard it`);
      return 0;
    }
    ctx.map.write([{ type: "removed", id, ...flag }]);
    const after = ctx.map.read().map;
    const taken = [...(after.removals.get(id)?.taken ?? [])].map((t) => `#${t.node.id}`);
    io.out(`removed ${taken.join(", ")}`);
    return 0;
  },
});
