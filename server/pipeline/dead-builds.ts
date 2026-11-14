// Finds the builds whose process died and starts each one again as a fresh pass of the same build.
// See #build-died, #build-retry-cap and #pipe-builder-running.
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import type { BoardState } from "../board/fold";
import { processAlive } from "../board/running";
import { openBoard } from "../board/store";
import { FREE_PASS_LIMIT, standing, ticketPasses } from "./cap-counter";
import { branchOf, releaseBranch } from "./worktree";

export type DeadBuild = { build: string; ticket: string; cap: number; passes: number };

/** A build is dead when the board has its start, no end, and its process is gone. */
export function deadBuilds(
  board: BoardState,
  alive: (pid: number) => boolean = processAlive,
): DeadBuild[] {
  return Object.entries(board.builds ?? {})
    .filter(([, build]) => build.ended === undefined && !alive(build.pid))
    .map(([build, found]) => ({
      build,
      ticket: found.ticket,
      cap: found.cap,
      passes: found.passes,
    }));
}

/** A process that runs a build. Only its exit is read. */
export type BuildProcess = { exited: Promise<unknown> };

/** Starts the build verb for one ticket as a process group of its own, so it outlives the server. */
export type StartBuild = (
  mapDir: string,
  ticket: string,
  cap: number,
  resume?: string,
) => BuildProcess;

const MAIN_FILE = join(import.meta.dirname, "..", "cli", "main.ts");

export const startBuildProcess: StartBuild = (mapDir, ticket, cap, resume) => {
  const args = ["build", ticket, "--cap", String(cap), ...(resume ? ["--resume", resume] : [])];
  const proc = Bun.spawn(
    existsSync(MAIN_FILE) ? [process.execPath, MAIN_FILE, ...args] : [process.execPath, ...args],
    {
      cwd: dirname(mapDir),
      stdin: "ignore",
      stdout: "ignore",
      stderr: "ignore",
      detached: true,
    },
  );
  proc.unref();
  return proc;
};

/** The runs that are in progress, so two triggers never write the same death twice. */
const queues = new Map<string, Promise<unknown>>();

/**
 * Ends every dead build with the reason died and starts a fresh pass of each from its branch. A
 * death is a red pass of the class dead, with no wall time and no cost. Returns the builds restarted.
 */
export function recoverDeadBuilds(
  mapDir: string,
  deps: { start?: StartBuild; alive?: (pid: number) => boolean } = {},
): Promise<string[]> {
  const run = (queues.get(mapDir) ?? Promise.resolve()).then(() => recoverOnce(mapDir, deps));
  queues.set(
    mapDir,
    run.catch(() => undefined),
  );
  return run;
}

async function recoverOnce(
  mapDir: string,
  deps: { start?: StartBuild; alive?: (pid: number) => boolean },
): Promise<string[]> {
  const start = deps.start ?? startBuildProcess;
  const store = await openBoard(mapDir);
  const restarted: string[] = [];
  for (const dead of deadBuilds(store.read().board, deps.alive)) {
    const folded = store.read().board;
    const ticket = folded.tickets.get(dead.ticket);
    const at = new Date().toISOString();
    const passLog = ticketPasses(folded.passLog ?? [], dead.ticket, ticket?.capResetAt);
    // The death is a free pass: it counts toward the free-pass ceiling, never toward the cap.
    const where = standing(
      [...passLog.records, { build: dead.build, result: "red", class: "dead" }],
      dead.build,
      dead.cap,
      passLog.resetAfter,
    );
    const archived = ticket?.archived === true;
    const stops = where.stop !== undefined || archived;
    const reason = archived
      ? "the build process died, and its ticket is archived"
      : where.stop === "free-pass ceiling"
        ? `the build process died; free-pass ceiling: ${FREE_PASS_LIMIT} red passes in a row blamed nothing in the code`
        : where.stop !== undefined
          ? `the build process died; ${where.stop}`
          : "the build process died";
    try {
      store.write([
        {
          type: "pass_recorded",
          build: dead.build,
          pass: dead.passes + 1,
          result: "red",
          class: "dead",
          gate: { kind: "broken" },
          wallMs: 0,
          cost: 0,
          at,
        },
        { type: "build_ended", build: dead.build, result: "died", reason, at },
      ]);
    } catch {
      continue; // another writer ended this build first
    }
    if (stops) {
      // A build that stops for good leaves the building column. An archived ticket keeps its column.
      if (!archived) {
        try {
          store.write([{ type: "ticket_moved", id: dead.ticket, to: "ready", reason }]);
        } catch {
          // the ticket is no longer in building; nothing to move
        }
      }
      continue;
    }
    // The dead pass left its worktree behind; the branch must be free for the fresh pass.
    if (folded.target !== undefined) await releaseBranch(folded.target, branchOf(dead.ticket));
    const proc = start(mapDir, dead.ticket, dead.cap, dead.build);
    restarted.push(dead.build);
    // When this process exits too, the server looks for dead builds again.
    void proc.exited.then(() => recoverDeadBuilds(mapDir, deps)).catch(() => undefined);
  }
  return restarted;
}
