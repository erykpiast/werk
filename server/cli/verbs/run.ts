// Runs the merge loop over a planned subtree; running it again resumes. See #agents-cli-run,
// #build-merge and #build-parallel.
import { openBoard } from "../../board/store";
import { parseBudget } from "../../pipeline/run-budget";
import { driveRun } from "../../pipeline/run-drive";
import { runGuard } from "../../pipeline/run-guard";
import { parallelSetting, startRun } from "../../pipeline/run-loop";
import { Refused, register } from "../registry";

const DEFAULT_CAP = 5;

register({
  verb: "run",
  summary:
    "Build the tickets of a planned subtree and merge each green one onto the main line; run again to resume",
  positionals: [{ name: "subtree", kind: "id" }],
  flags: [
    { name: "cap", kind: "text" },
    { name: "budget", kind: "text" },
  ],
  async run(call, io, ctx) {
    const subtree = call.positionals.subtree as string;
    const board = await openBoard(ctx.map.dir);
    const folded = board.read().board;
    if (folded.target === undefined) {
      throw new Refused(
        "run: no target is set; set one first with the target command, a run never guesses a location",
      );
    }
    if (![...folded.tickets.keys()].some((id) => id.startsWith(`${subtree}/`))) {
      throw new Refused(`run: no ticket of ${subtree} is on the board`);
    }
    const { map } = ctx.read();
    const blocked = runGuard(folded, (id) => map.nodes.get(id)?.parent, subtree);
    if (blocked !== undefined) throw new Refused(`run: ${blocked}`);
    const capText = call.flags.cap;
    const cap = capText === undefined ? DEFAULT_CAP : Number(capText);
    if (!Number.isInteger(cap) || cap < 1) {
      throw new Refused("run: --cap is a whole number of 1 or more");
    }

    const budgetText = call.flags.budget;
    const budget = budgetText === undefined ? undefined : parseBudget(budgetText);
    if (budgetText !== undefined && budget === undefined) {
      throw new Refused("run: --budget is a number of dollars, 0 or more");
    }

    const handle = startRun({
      subtree,
      target: folded.target,
      cap,
      parallel: parallelSetting(),
      map: ctx.map,
      ...(budget === undefined ? {} : { budget }),
    });
    return driveRun(handle, io);
  },
});
