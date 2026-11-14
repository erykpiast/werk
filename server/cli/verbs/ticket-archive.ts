// Archives a ticket. See #agents-cli-tickets and #pipe-ticket-moves.
import { openBoard } from "../../board/store";
import { register } from "../registry";

register({
  verb: "ticket archive",
  summary: "Archive a ready, blocked or building ticket, with a reason",
  positionals: [{ name: "id", kind: "id" }],
  flags: [{ name: "reason", kind: "text", required: true }],
  async run(call, io, ctx) {
    const id = call.positionals.id as string;
    const store = await openBoard(ctx.map.dir);
    const column = store.read().board.tickets.get(id)?.column;
    store.write([{ type: "ticket_archived", id, reason: call.flags.reason, actor: call.actor }]);
    io.out(`${id} archived from ${column}`);
    return 0;
  },
});
