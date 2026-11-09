// Moves a ticket between ready and blocked. See #agents-cli-tickets and #pipe-ticket-moves.
// The command line makes only the agent's moves; the other moves belong to the loops.
import { openBoard } from "../../board/store";
import { isColumn, moveRule } from "../../board/ticket-moves";
import { Refused, register } from "../registry";

const AGENT_COLUMNS = ["ready", "blocked"];

register({
  verb: "ticket move",
  summary: "Move a ticket between ready and blocked, with a reason",
  positionals: [{ name: "id", kind: "id" }],
  flags: [
    { name: "to", kind: "text", required: true },
    { name: "reason", kind: "text", required: true },
  ],
  async run(call, io, ctx) {
    const id = call.positionals.id as string;
    const to = call.flags.to as string;
    const store = await openBoard(ctx.map.dir);
    const ticket = store.read().board.tickets.get(id);
    if (ticket === undefined) throw new Refused(`no ticket ${id} is on the board`);
    if (!isColumn(to)) throw new Refused(`${to} is not a column`);
    const rule = moveRule(ticket.column, to);
    if (rule !== undefined) throw new Refused(rule);
    if (!AGENT_COLUMNS.includes(ticket.column) || !AGENT_COLUMNS.includes(to)) {
      throw new Refused(
        `the command line moves a ticket only between ready and blocked, not ${ticket.column} to ${to}`,
      );
    }
    store.write([{ type: "ticket_moved", id, to, reason: call.flags.reason, actor: call.actor }]);
    io.out(`${id} moved from ${ticket.column} to ${to}`);
    return 0;
  },
});
