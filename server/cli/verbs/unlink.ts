// Takes one link out of the map; the log keeps it. See #agents-cli-write.
import { register } from "../registry";

register({
  verb: "unlink",
  summary: "Take one link out of the map",
  positionals: [
    { name: "from", kind: "id" },
    { name: "to", kind: "id" },
  ],
  flags: [{ name: "type", kind: "text", required: true }],
  run(call, io, ctx) {
    const { from, to } = call.positionals as { from: string; to: string };
    const link = call.flags.type as string;
    ctx.map.write([{ type: "unlinked", from, to, link }]);
    io.out(`#${from} ${link} #${to} is unlinked`);
    return 0;
  },
});
