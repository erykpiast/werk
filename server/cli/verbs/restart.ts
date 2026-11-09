// Ends a subtree's unfinished work and runs it again from its current ticket folder. See #agents-cli-restart,
// #build-run-guard and #ui-build-resume. Without the confirm flag it only prints what it would end.
import { readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { processAlive } from "../../board/running";
import { openBoard } from "../../board/store";
import { LOG_FILE } from "../../map/store";
import { driveRun } from "../../pipeline/run-drive";
import { runGuard } from "../../pipeline/run-guard";
import { parallelSetting, startRun } from "../../pipeline/run-loop";
import { cardVersions, versionOf } from "../../ticket/card-version";
import { checkFolder, failureLines } from "../../ticket/folder-checks";
import { placeEvents } from "../../ticket/place-plan";
import { renumber } from "../../ticket/renumber";
import { Refused, register } from "../registry";

const DEFAULT_CAP = 5;
const REASON = "restart";
const UNFINISHED = ["ready", "blocked", "building", "merging"];

register({
  verb: "restart",
  summary:
    "End the unfinished work of a subtree and run it again; lists what it ends until --confirm is given",
  positionals: [{ name: "subtree", kind: "id" }],
  flags: [{ name: "cap", kind: "text" }, { name: "confirm" }],
  async run(call, io, ctx) {
    const subtree = call.positionals.subtree as string;
    const { map } = ctx.read();
    const store = await openBoard(ctx.map.dir);
    const folded = store.read().board;
    if (folded.target === undefined) {
      throw new Refused(
        "restart: no target is set; set one first with the target command, a run never guesses a location",
      );
    }
    const known = [...folded.tickets.keys()].some((id) => id.startsWith(`${subtree}/`));
    if (!map.nodes.has(subtree) && !known)
      throw new Refused(`restart: subtree ${subtree} is not found`);
    const blocked = runGuard(folded, (id) => map.nodes.get(id)?.parent, subtree);
    if (blocked !== undefined) throw new Refused(`restart: ${blocked}`);
    const capText = call.flags.cap;
    const cap = capText === undefined ? DEFAULT_CAP : Number(capText);
    if (!Number.isInteger(cap) || cap < 1) {
      throw new Refused("restart: --cap is a whole number of 1 or more");
    }

    const prefix = `${subtree}/`;
    const unfinished = [...folded.tickets.values()].filter(
      (t) => t.id.startsWith(prefix) && !t.archived && UNFINISHED.includes(t.column),
    );
    const builds = Object.entries(folded.builds ?? {}).filter(
      ([, b]) => b.ended === undefined && b.ticket.startsWith(prefix),
    );
    for (const [id, build] of builds)
      io.out(`would cancel build ${id} of ${build.ticket}, keeping its branch`);
    for (const t of unfinished) io.out(`would archive ${t.id} (${t.column}): ${t.title}`);
    const done = [...folded.tickets.values()].filter(
      (t) => t.id.startsWith(prefix) && t.column === "done",
    ).length;
    if (call.flags.confirm === undefined) {
      io.out(`${done} done ticket(s) stay. Nothing changed; run again with --confirm to restart.`);
      return 0;
    }

    const plan = join(ctx.map.dir, "plans", subtree);
    const spec = join(plan, "spec.md");
    const checks = checkFolder("restart", join(plan, "tickets"), spec, map, subtree);
    if (typeof checks === "string") throw new Refused(checks);

    const events = [];
    for (const [id, build] of builds) {
      if (processAlive(build.pid)) continue; // a live build sees the archive and ends itself
      events.push({ type: "build_ended", build: id, result: "archived", reason: REASON });
    }
    for (const t of unfinished) {
      if (t.column === "merging") {
        events.push({
          type: "ticket_moved",
          id: t.id,
          to: "ready",
          reason: REASON,
          actor: REASON,
        });
      }
      events.push({ type: "ticket_archived", id: t.id, reason: REASON, actor: REASON });
    }
    store.write(events);

    // Archived ids are never written again: every file that is not done moves to a number after the highest.
    const tickets = join(plan, "tickets");
    const numberOf = (id: string) => Number(id.slice(prefix.length));
    const all = [...store.read().board.tickets.values()].filter((t) => t.id.startsWith(prefix));
    const keep = new Set(all.filter((t) => t.column === "done").map((t) => numberOf(t.id)));
    const after = Math.max(0, ...all.map((t) => numberOf(t.id)));
    const files = readdirSync(tickets)
      .filter((name) => name.endsWith(".md"))
      .map((name) => ({ name, text: readFileSync(join(tickets, name), "utf8") }));
    // A new name can equal another moved file's old name, so every source goes before any file is written.
    const moves = renumber(files, keep, after);
    for (const moved of moves) rmSync(join(tickets, moved.from));
    for (const moved of moves) writeFileSync(join(tickets, moved.file.name), moved.file.text);
    const again = checkFolder("restart", tickets, spec, map, subtree);
    if (typeof again === "string") throw new Refused(again);

    const versions = cardVersions(readFileSync(join(ctx.map.dir, LOG_FILE), "utf8"));
    const placed = placeEvents({
      subtree,
      ...again,
      board: store.read().board,
      version: (card) => versionOf(versions, card),
      actor: call.actor,
    });
    store.write(placed.events);
    for (const line of [...failureLines(again), ...placed.report]) io.out(line);
    io.out(`archived ${unfinished.length} ticket(s), cancelled ${builds.length} build(s)`);

    return driveRun(
      startRun({
        subtree,
        target: folded.target,
        cap,
        parallel: parallelSetting(),
        map: ctx.map,
      }),
      io,
    );
  },
});
