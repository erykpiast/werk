// Prints the board's tickets by column, archived last, and the log lines the fold set aside. See #agents-cli-tickets.
import { openBoard } from "../../board/store";
import { COLUMNS } from "../../board/ticket-moves";
import { Refused, register } from "../registry";

register({
  verb: "ticket list",
  summary: "Print every ticket by column, archived last; --run limits it to one run's tickets",
  flags: [{ name: "run", kind: "id" }],
  run(call, io, ctx) {
    return openBoard(ctx.map.dir).then((store) => {
      const { board, setAside } = store.read();
      for (const { line, rule } of setAside) io.out(`warning: board log line ${line}: ${rule}`);
      const runId = call.flags.run;
      const run = runId === undefined ? undefined : board.runs?.[runId];
      if (runId !== undefined && run === undefined) throw new Refused(`no run ${runId}`);
      const tickets = [...board.tickets.values()]
        .filter((t) => run === undefined || t.id.startsWith(`${run.subtree}/`))
        .sort(
          (a, b) =>
            Number(a.archived) - Number(b.archived) ||
            COLUMNS.indexOf(a.column) - COLUMNS.indexOf(b.column) ||
            a.rank - b.rank,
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
