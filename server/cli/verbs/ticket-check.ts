// Checks a folder of ticket files against a spec and a subtree. See #agents-cli-tickets and #plan-ticket-checks.
// Exit 0 when every check passes, 1 when a check fails, 2 when the checks could not run.
import { openBoard } from "../../board/store";
import { cardsFlag, checkFolder, failureLines } from "../../ticket/folder-checks";
import { register } from "../registry";

register({
  verb: "ticket check",
  summary:
    "Check a folder of ticket files against a spec and a subtree, with an optional --cards list of card ids that must be cited; exit 0 pass, 1 failed check, 2 broken call",
  positionals: [{ name: "folder", kind: "text" }],
  flags: [
    { name: "spec", kind: "text", required: true },
    { name: "subtree", kind: "id", required: true },
    { name: "cards", kind: "text" },
  ],
  async run(call, io, ctx) {
    const { map } = ctx.read();
    const board = (await openBoard(ctx.map.dir)).read().board;
    const checks = checkFolder(
      "ticket check",
      call.positionals.folder as string,
      call.flags.spec as string,
      map,
      call.flags.subtree as string,
      cardsFlag(call.flags.cards),
      board,
    );
    if (typeof checks === "string") {
      io.err(checks);
      return 2;
    }
    const lines = failureLines(checks);
    if (lines.length === 0) {
      io.out(`ticket check: ${checks.tickets.length} tickets pass`);
      return 0;
    }
    for (const line of lines) io.out(line);
    return 1;
  },
});
