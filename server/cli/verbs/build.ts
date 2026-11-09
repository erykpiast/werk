// Builds one ticket of the board in the project's target repository. See #agents-cli-build,
// #build-ticket and #build-target.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { openBoard } from "../../board/store";
import { runBuild } from "../../pipeline/build-loop";
import { proposeDecisions } from "../../pipeline/decision-cards";
import { findTicketFile } from "../../ticket/files";
import { Refused, register } from "../registry";

const DEFAULT_CAP = 5;

register({
  verb: "build",
  summary:
    "Build one ticket in its own worktree of the target repository, with a retry cap; --resume continues a dead build",
  positionals: [{ name: "ticket", kind: "id" }],
  flags: [
    { name: "cap", kind: "text" },
    { name: "resume", kind: "text" },
  ],
  async run(call, io, ctx) {
    const id = call.positionals.ticket as string;
    const board = await openBoard(ctx.map.dir);
    const folded = board.read().board;
    if (folded.target === undefined) {
      throw new Refused("build: no target is set; set one first, a build never guesses a location");
    }
    if (!folded.tickets.has(id)) throw new Refused(`no ticket ${id} is on the board`);

    const capText = call.flags.cap;
    const cap = capText === undefined ? DEFAULT_CAP : Number(capText);
    if (!Number.isInteger(cap) || cap < 1) {
      throw new Refused("build: --cap is a whole number of 1 or more");
    }

    const [subtree, number] = id.split("/") as [string, string];
    const plan = join(ctx.map.dir, "plans", subtree);
    const folder = join(plan, "tickets");
    const specPath = join(plan, "spec.md");
    const file = findTicketFile(folder, Number(number));
    if (file === undefined) throw new Refused(`build: no ticket file for ${id} in ${folder}`);

    const result = await runBuild({
      ticketId: id,
      target: folded.target,
      cap,
      map: ctx.map,
      ticketText: readFileSync(file, "utf8"),
      specText: existsSync(specPath) ? readFileSync(specPath, "utf8") : "",
      ...(call.flags.resume === undefined ? {} : { resume: call.flags.resume }),
    });
    io.out(
      `build ${result.build}: ${result.result} after ${result.passes} pass(es): ${result.reason}`,
    );
    if (result.branch !== undefined) io.out(`branch: ${result.branch}`);
    // A build inside a run leaves its decisions to the run's end. See #build-agent-decisions.
    if (process.env.WERK_RUN === undefined || process.env.WERK_RUN === "") {
      try {
        const cards = await proposeDecisions(ctx.map, (ticket) => ticket === id);
        if (cards.length > 0) io.out(`proposed: ${cards.map((c) => `#${c}`).join(", ")}`);
      } catch (error) {
        io.err(`decisions: ${(error as Error).message}`);
        return 1;
      }
    }
    return result.result === "green" ? 0 : 1;
  },
});
