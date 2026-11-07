// Adds one note to the thread of a card. See #agents-cli-convos.
import { PERSON_ACTOR } from "../args";
import { register } from "../registry";

register({
  verb: "say",
  summary: "Add one note to the thread of a card that is in the map",
  positionals: [
    { name: "id", kind: "id" },
    { name: "note", kind: "text" },
  ],
  run(call, io, ctx) {
    const by = call.actor === PERSON_ACTOR ? "person" : "agent";
    ctx.map.write([{ type: "noted", id: call.positionals.id, by, text: call.positionals.note }]);
    io.out(`noted #${call.positionals.id}`);
    return 0;
  },
});
