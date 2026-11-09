// Restores an archived ticket to the column it kept. See #agents-cli-tickets and #pipe-ticket-moves.
import { openBoard } from "../../board/store";
import { register } from "../registry";

register({
  verb: "ticket restore",
  summary: "Restore an archived ticket to the column it was in, with a reason",
  positionals: [{ name: "id", kind: "id" }],
  flags: [{ name: "reason", kind: "text", required: true }],
  async run(call, io, ctx) {
    const id = call.positionals.id as string;
    const store = await openBoard(ctx.map.dir);
    store.write([{ type: "ticket_restored", id, reason: call.flags.reason, actor: call.actor }]);
    const column = store.read().board.tickets.get(id)?.column;
    io.out(`${id} is restored to ${column}`);
    return 0;
  },
});
