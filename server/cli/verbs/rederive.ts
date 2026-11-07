// Confirms a stale card: clears its marks when the list names every link it read.
// See #agents-cli-review and #map-review-confirm.
import { decideCheck, formatRefusal } from "../../map/decide";
import type { Event } from "../../map/fold";
import { marksOf } from "../../map/marks";
import { normalizeId } from "../args";
import { Refused, register } from "../registry";

register({
  verb: "rederive",
  summary:
    "Clear the stale marks of a card when the confirm list names every older depends_on target",
  positionals: [{ name: "id", kind: "id" }],
  flags: [
    { name: "confirm", kind: "text" },
    { name: "status", kind: "text" },
  ],
  run(call, io, ctx) {
    const id = call.positionals.id as string;
    const status = call.flags.status;
    if (status !== undefined && status !== "decided") {
      throw new Refused("rederive moves a card only to the decided status");
    }
    const { map } = ctx.read();
    if (!map.nodes.has(id)) throw new Refused(`no node ${id}`);
    if (marksOf(map, id).length === 0) {
      io.out(`#${id} carries no stale mark: nothing was written`);
      return 0;
    }
    const confirm = (call.flags.confirm ?? "")
      .split(",")
      .map((target) => normalizeId(target.trim()))
      .filter((target) => target !== "");
    const events: Event[] = [{ type: "rederived", id, confirm }];
    if (status !== undefined) {
      if (map.nodes.get(id)?.status === "decided") {
        // A decided card moves by no status change, so the decide check runs on its own.
        const missing = decideCheck(map, id);
        if (missing.length > 0) throw new Refused(formatRefusal(id, missing));
      } else {
        events.push({ type: "status_set", id, status });
      }
    }
    ctx.map.write(events);
    io.out(`#${id} is confirmed${status === undefined ? "" : " and decided"}`);
    return 0;
  },
});
