// Checks a folder of ticket files, with an optional spec. See #agents-cli-tickets and #plan-ticket-checks.
// Exit 0 when every check passes, 1 when a check fails, 2 when the checks could not run.
import { openBoard } from "../../board/store";
import { cardsFlag, checkFolder, failureLines, subtreeOfFolder } from "../../ticket/folder-checks";
import { register } from "../registry";

register({
  verb: "ticket check",
  summary:
    "Check a folder of ticket files, with an optional --cards list of card ids that must be cited and an optional --spec file (no spec skips the stories check); exit 0 pass, 1 failed check, 2 broken call",
  positionals: [{ name: "folder", kind: "text" }],
  flags: [
    { name: "spec", kind: "text" },
    { name: "cards", kind: "text" },
  ],
  async run(call, io, ctx) {
    const { map } = ctx.read();
    const board = (await openBoard(ctx.map.dir)).read().board;
    const folder = call.positionals.folder as string;
    const checks = checkFolder(
      "ticket check",
      folder,
      call.flags.spec,
      map,
      subtreeOfFolder(folder),
      cardsFlag(call.flags.cards),
      board,
    );
    if (typeof checks === "string") {
      io.err(checks);
      return 2;
    }
    const lines = failureLines(checks);
    const skipped = checks.storiesSkipped ? ", stories check skipped: no spec" : "";
    if (lines.length === 0) {
      io.out(`ticket check: ${checks.tickets.length} tickets pass${skipped}`);
      return 0;
    }
    for (const line of lines) io.out(line);
    return 1;
  },
});
