// Sets who decides a card. See #map-contract: who decides is the first fact the decide check wants.
import { register } from "../registry";

register({
  verb: "who",
  summary: "Set who decides a card: you, me or prototype",
  positionals: [
    { name: "id", kind: "id" },
    { name: "who", kind: "text" },
  ],
  run(call, io, ctx) {
    const { id, who } = call.positionals as { id: string; who: string };
    ctx.map.write([{ type: "who_set", id, who }]);
    io.out(`#${id} is decided by ${who}`);
    return 0;
  },
});
