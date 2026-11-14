// Places a subtree's ticket folder on the board. See #agents-cli-tickets, #plan-ticket-checks and #pipe-board-replan.
// Exit 0 when every check passes, 1 when an own or set check fails after the passing tickets are placed, 2 when the checks could not run.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { openBoard } from "../../board/store";
import { LOG_FILE } from "../../map/store";
import { runGuard } from "../../pipeline/run-guard";
import { cardVersions, versionOf } from "../../ticket/card-version";
import { cardsFlag, checkFolder, failureLines } from "../../ticket/folder-checks";
import { placeEvents } from "../../ticket/place-plan";
import { Refused, register } from "../registry";

register({
  verb: "ticket place",
  summary:
    "Place a folder of ticket files on the board, with an optional --cards list of card ids that must be cited; exit 0 pass, 1 failed check, 2 broken call",
  positionals: [{ name: "folder", kind: "text" }],
  flags: [
    { name: "spec", kind: "text", required: true },
    { name: "subtree", kind: "id", required: true },
    { name: "cards", kind: "text" },
  ],
  async run(call, io, ctx) {
    const { map } = ctx.read();
    const subtree = call.flags.subtree as string;
    const store = await openBoard(ctx.map.dir);
    const checks = checkFolder(
      "ticket place",
      call.positionals.folder as string,
      call.flags.spec as string,
      map,
      subtree,
      cardsFlag(call.flags.cards),
      store.read().board,
    );
    if (typeof checks === "string") {
      io.err(checks);
      return 2;
    }
    const blocked = runGuard(store.read().board, (id) => map.nodes.get(id)?.parent, subtree);
    if (blocked !== undefined) throw new Refused(`ticket place: ${blocked}`);
    const versions = cardVersions(readFileSync(join(ctx.map.dir, LOG_FILE), "utf8"));
    const { events, report } = placeEvents({
      subtree,
      ...checks,
      board: store.read().board,
      version: (card) => versionOf(versions, card),
      actor: call.actor,
    });
    store.write(events);
    for (const line of [...failureLines(checks), ...report]) io.out(line);
    return checks.own.length === 0 && checks.set.length === 0 ? 0 : 1;
  },
});
