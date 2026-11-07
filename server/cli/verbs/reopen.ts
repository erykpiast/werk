// Reopens a decided or postponed card. See #agents-cli-review and #map-reopen.
// The reason defaults to invalidated. An invalidated or rejected reopen marks the next hop stale.
import { staleMarks } from "../../map/marks";
import { pausedMarks } from "../../map/pause";
import { register } from "../registry";

/** Today's date as YYYY-MM-DD, the date that the trace shows. */
export function today(): string {
  return new Date().toISOString().slice(0, 10);
}

register({
  verb: "reopen",
  summary: "Reopen a decided or postponed card as invalidated, rejected or postponed",
  positionals: [{ name: "id", kind: "id" }],
  flags: [
    { name: "reason", kind: "text" },
    { name: "why", kind: "text" },
  ],
  run(call, io, ctx) {
    const id = call.positionals.id as string;
    const reason = call.flags.reason ?? "invalidated";
    ctx.map.write([{ type: "reopened", id, reason, why: call.flags.why ?? "", date: today() }]);
    io.out(`#${id} is reopened as ${reason}`);
    const marked = staleMarks(ctx.map.read().map).filter((mark) => mark.origin === id);
    for (const mark of marked)
      io.out(`  #${mark.card} is stale: review it with werk show ${mark.card}`);
    const paused = pausedMarks(ctx.map.read().map).filter((mark) => mark.origin === id);
    for (const mark of paused) io.out(`  #${mark.card} is paused`);
    return 0;
  },
});
