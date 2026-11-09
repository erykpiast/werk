// Records the cause a builder names for the last failure of its build. See #build-dispute and
// #build-missing-decision. A false finding goes to the arbiter if the grader holds it again.

import { NAMED_CAUSES } from "../../board/events/cause-named";
import { openBoard } from "../../board/store";
import { Refused, register } from "../registry";

register({
  verb: "cause",
  summary: "Name the cause of the last failure of a build: a false finding or a spec gap",
  positionals: [{ name: "ticket", kind: "id" }],
  flags: [
    { name: "cause", kind: "text", required: true },
    { name: "reason", kind: "text", required: true },
    { name: "line", kind: "text", repeatable: true },
  ],
  async run(call, io, ctx) {
    const ticket = call.positionals.ticket as string;
    const build = process.env.WERK_BUILD ?? "";
    if (build === "") throw new Refused("a cause belongs to a build, and no build is running");
    const cause = (call.flags.cause ?? "").trim();
    if (!(NAMED_CAUSES as readonly string[]).includes(cause)) {
      throw new Refused(`a cause is ${NAMED_CAUSES.join(" or ")}`);
    }
    const lines = (call.flags.line ?? "")
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line !== "");
    const board = await openBoard(ctx.map.dir);
    board.write([
      {
        type: "cause_named",
        id: ticket,
        build,
        cause,
        reason: call.flags.reason ?? "",
        lines,
        actor: call.actor,
      },
    ]);
    io.out(`the cause of ${ticket} is named: ${cause}`);
    return 0;
  },
});
