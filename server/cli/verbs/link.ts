// Makes one link between two nodes. See #agents-cli-write, #map-links and #map-depends.
import { register } from "../registry";

register({
  verb: "link",
  summary: "Link two nodes; a depends_on link needs --why, a refines link sets the parent",
  positionals: [
    { name: "from", kind: "id" },
    { name: "to", kind: "id" },
  ],
  flags: [
    { name: "type", kind: "text", required: true },
    { name: "why", kind: "text" },
  ],
  run(call, io, ctx) {
    const { from, to } = call.positionals as { from: string; to: string };
    const link = call.flags.type as string;
    const why = call.flags.why;
    ctx.map.write([{ type: "linked", from, to, link, ...(why === undefined ? {} : { why }) }]);
    io.out(`#${from} ${link} #${to}`);
    return 0;
  },
});
