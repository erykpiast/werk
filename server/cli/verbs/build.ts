// Builds one ticket of the board in the project's target repository. See #agents-cli-build,
// #build-ticket and #build-target.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { openBoard } from "../../board/store";
import { runBuild } from "../../pipeline/build-loop";
import { ticketNumber } from "../../ticket/parse";
import { Refused, register } from "../registry";

const DEFAULT_CAP = 5;

/** The ticket file of a ticket id: the file in the folder whose leading digits are the ticket's number. */
function findTicketFile(folder: string, number: number): string | undefined {
  if (!existsSync(folder)) return undefined;
  const name = readdirSync(folder)
    .filter((file) => file.endsWith(".md") && ticketNumber(file) === number)
    .sort()[0];
  return name === undefined ? undefined : join(folder, name);
}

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
    return result.result === "green" ? 0 : 1;
  },
});
