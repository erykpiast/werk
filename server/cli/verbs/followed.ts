// Closes one card obligation with "no new decision". See #agents-cli-followed and #build-card-obligation.
import { normalizeId } from "../args";
import { Refused, register } from "../registry";

register({
  verb: "followed",
  summary: "Close a card obligation with the decided cards the pass followed",
  positionals: [{ name: "obligation", kind: "id" }],
  flags: [{ name: "cards", kind: "text", required: true }],
  run(call, io, ctx) {
    const id = call.positionals.obligation as string;
    const cards = (call.flags.cards ?? "")
      .split(",")
      .map((card) => normalizeId(card.trim()))
      .filter((card) => card !== "");
    if (cards.length === 0) throw new Refused("a followed record names at least one card");
    ctx.map.write([{ type: "obligation_closed", id, how: "followed", cards, actor: call.actor }]);
    io.out(`${id} is closed: no new decision; followed ${cards.map((c) => `#${c}`).join(", ")}`);
    return 0;
  },
});
