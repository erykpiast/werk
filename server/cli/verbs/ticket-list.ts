// Prints every ticket of the board with its column and reason. See #agents-cli-tickets.
import { openBoard } from "../../board/store";
import { COLUMNS } from "../../board/ticket-moves";
import { register } from "../registry";

register({
  verb: "ticket list",
  summary: "Print every ticket with its column and reason",
  run(_call, io, ctx) {
    return openBoard(ctx.map.dir).then((store) => {
      const { board, setAside } = store.read();
      for (const { line, rule } of setAside) io.out(`warning: board log line ${line}: ${rule}`);
      const tickets = [...board.tickets.values()].sort(
        (a, b) => COLUMNS.indexOf(a.column) - COLUMNS.indexOf(b.column) || a.rank - b.rank,
      );
      if (tickets.length === 0) io.out("no tickets");
      for (const t of tickets) {
        const archived = t.archived
          ? ` (archived by ${t.archive?.actor ?? ""}: ${t.archive?.reason ?? ""})`
          : "";
        const reason = t.reason === "" ? "" : `  ${t.reason}`;
        io.out(`${t.id}  ${t.column}${archived}${reason}  ${t.title}`);
      }
      return 0;
    });
  },
});
