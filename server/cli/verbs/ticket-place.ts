// Places a subtree's ticket folder on the board. See #agents-cli-tickets, #plan-ticket-checks and #pipe-board-replan.
// Exit 0 when every check passes, 1 when an own or set check fails after the passing tickets are placed, 2 when the checks could not run.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { openBoard } from "../../board/store";
import { LOG_FILE } from "../../map/store";
import { runGuard } from "../../pipeline/run-guard";
import { planFolder, SPEC_FILE } from "../../plan/spec-stage";
import { TICKETS_FOLDER } from "../../plan/ticket-stage";
import { cardVersions, versionOf } from "../../ticket/card-version";
import { checkFolder, failureLines } from "../../ticket/folder-checks";
import { placeEvents } from "../../ticket/place-plan";
import { Refused, register } from "../registry";

register({
  verb: "ticket place",
  summary:
    "Place the tickets of a subtree's plan folder on the board; exit 0 pass, 1 failed check, 2 broken call",
  positionals: [{ name: "subtree", kind: "id" }],
  async run(call, io, ctx) {
    const { map } = ctx.read();
    const subtree = call.positionals.subtree as string;
    const store = await openBoard(ctx.map.dir);
    const plan = planFolder(ctx.map.dir, subtree);
    const checks = checkFolder(
      "ticket place",
      join(plan, TICKETS_FOLDER),
      join(plan, SPEC_FILE),
      map,
      subtree,
      undefined,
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
