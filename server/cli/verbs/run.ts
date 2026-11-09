// Runs the merge loop over a planned subtree; running it again resumes. See #agents-cli-run,
// #build-merge and #build-parallel.
import { openBoard } from "../../board/store";
import { parallelSetting, startRun } from "../../pipeline/run-loop";
import { Refused, register } from "../registry";

const DEFAULT_CAP = 5;

register({
  verb: "run",
  summary:
    "Build the tickets of a planned subtree and merge each green one onto the main line; run again to resume",
  positionals: [{ name: "subtree", kind: "id" }],
  flags: [{ name: "cap", kind: "text" }],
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
    const capText = call.flags.cap;
    const cap = capText === undefined ? DEFAULT_CAP : Number(capText);
    if (!Number.isInteger(cap) || cap < 1) {
      throw new Refused("run: --cap is a whole number of 1 or more");
    }

    const handle = startRun({
      subtree,
      target: folded.target,
      cap,
      parallel: parallelSetting(),
      map: ctx.map,
    });
    const onSignal = (name: string) => () => handle.stop(`stopped by ${name}`);
    const handlers = (["SIGINT", "SIGTERM", "SIGHUP"] as const).map((name) => {
      const handler = onSignal(name);
      process.on(name, handler);
      return [name, handler] as const;
    });
    const result = await handle.done;
    for (const [name, handler] of handlers) process.off(name, handler);

    io.out(`run ${result.run}: ${result.how}: ${result.reason}`);
    io.out(`merged: ${result.merged.length === 0 ? "none" : result.merged.join(", ")}`);
    for (const parked of result.parked) io.out(`parked: ${parked.id}: ${parked.reason}`);
    if (result.waiting.length > 0)
      io.out(`waiting on a parked ticket: ${result.waiting.join(", ")}`);
    if (result.proposalError !== undefined) io.err(`decisions: ${result.proposalError}`);
    return result.how === "finished" && result.parked.length === 0 && !result.proposalError ? 0 : 1;
  },
});
