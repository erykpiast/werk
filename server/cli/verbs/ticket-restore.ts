// Restores an archived ticket to the column it kept. See #agents-cli-tickets and #pipe-ticket-moves.
// A number after the slash alone names the one archived ticket that ends in it.
import { openBoard } from "../../board/store";
import { Refused, register } from "../registry";

register({
  verb: "ticket restore",
  summary:
    "Restore an archived ticket to the column it was in, by its full id or by the number after the slash, with a reason",
  positionals: [{ name: "id", kind: "id" }],
  flags: [{ name: "reason", kind: "text", required: true }],
  async run(call, io, ctx) {
    const store = await openBoard(ctx.map.dir);
    let id = call.positionals.id as string;
    if (/^[0-9]+$/.test(id)) {
      const number = Number(id);
      const fits = [...store.read().board.tickets.values()].filter(
        (t) => t.archived && Number(t.id.slice(t.id.lastIndexOf("/") + 1)) === number,
      );
      if (fits.length === 0) throw new Refused(`no archived ticket ends in ${id}`);
      if (fits.length > 1) {
        const names = fits.map((t) => t.id).join(", ");
        throw new Refused(`${id} fits more than one archived ticket: ${names}`);
      }
      id = (fits[0] as { id: string }).id;
    }
    store.write([{ type: "ticket_restored", id, reason: call.flags.reason, actor: call.actor }]);
    const column = store.read().board.tickets.get(id)?.column;
    io.out(`${id} is in ${column}`);
    return 0;
  },
});
