// Proposes a node as a ghost. See #agents-cli-write and #map-ghost.
import type { Event } from "../../map/fold";
import { register } from "../registry";

/** The card flags that become fields of the added event, as flag name then event field. */
const FIELDS: [flag: string, field: string][] = [
  ["body", "body"],
  ["status", "status"],
  ["who", "who"],
  ["no-basis", "no_basis"],
  ["unchallenged", "unchallenged"],
  ["why_not", "why_not"],
  ["url", "url"],
  ["finding", "finding"],
  ["obligation", "obligation"],
];

register({
  verb: "add",
  summary: "Propose a card, option or source as a ghost; a card with no parent goes under what",
  positionals: [{ name: "id", kind: "id" }],
  flags: [
    { name: "title", kind: "text", required: true },
    { name: "kind", kind: "text" },
    { name: "why", kind: "text" },
    { name: "body", kind: "text" },
    { name: "parent", kind: "id" },
    { name: "status", kind: "text" },
    { name: "who", kind: "text" },
    { name: "no-basis", kind: "text" },
    { name: "unchallenged", kind: "text" },
    { name: "why_not", kind: "text" },
    { name: "url", kind: "text" },
    { name: "finding", kind: "text" },
    { name: "obligation", kind: "id" },
  ],
  run(call, io, ctx) {
    const { flags } = call;
    const kind = flags.kind ?? "card";
    const event: Event = {
      type: "added",
      id: call.positionals.id as string,
      kind,
      title: flags.title as string,
      why: flags.why ?? "",
    };
    for (const [flag, field] of FIELDS) {
      const value = flags[flag];
      if (value !== undefined) event[field] = value;
    }
    const parent = flags.parent ?? (kind === "card" ? "what" : undefined);
    if (parent !== undefined) event.parent = parent;
    ctx.map.write([event]);
    io.out(`#${event.id} is proposed as a ${kind}; the person accepts it`);
    return 0;
  },
});
