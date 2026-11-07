// Records one kill criterion of a card. See #agents-cli-review and #map-kill.
import { register } from "../registry";

/** The flags that become fields of the killed event, as flag name then event field. */
const FIELDS: [flag: string, field: string][] = [
  ["source", "source"],
  ["metric", "metric"],
  ["threshold", "threshold"],
  ["window", "window"],
  ["min-sample", "min_sample"],
  ["text", "text"],
  ["reason", "reason"],
  ["review-date", "review_date"],
  ["fallback", "fallback"],
];

register({
  verb: "kill",
  summary: "Record one kill criterion in the form metric, manual, no-metric or revisit",
  positionals: [{ name: "id", kind: "id" }],
  flags: [
    { name: "form", kind: "text" },
    { name: "source", kind: "text" },
    { name: "metric", kind: "text" },
    { name: "threshold", kind: "text" },
    { name: "window", kind: "text" },
    { name: "min-sample", kind: "text" },
    { name: "text", kind: "text" },
    { name: "reason", kind: "text" },
    { name: "review-date", kind: "text" },
    { name: "fallback", kind: "id" },
    { name: "clear" },
  ],
  run(call, io, ctx) {
    const id = call.positionals.id as string;
    const { flags } = call;
    if (flags.clear !== undefined) {
      ctx.map.write([{ type: "kill_cleared", id }]);
      io.out(`#${id}: kill criteria cleared`);
      return 0;
    }
    const event: Record<string, unknown> = { type: "killed", id, form: flags.form ?? "" };
    for (const [flag, field] of FIELDS) {
      if (flags[flag] !== undefined) event[field] = flags[flag];
    }
    ctx.map.write([event as { type: string }]);
    const count = ctx.map.read().map.nodes.get(id)?.kill?.length ?? 0;
    io.out(`#${id}: kill criterion ${count} recorded`);
    return 0;
  },
});
