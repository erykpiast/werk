// The merge loop of one run: it builds the tickets of a planned subtree, up to a few at once, and
// merges each green one onto the main line, one at a time. See #build-merge, #build-parallel,
// #build-stuck-park and #build-column-live.
import { closeSync, existsSync, mkdirSync, openSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { BoardBuild, BoardState } from "../board/fold";
import { openBoard } from "../board/store";
import { CONFLICT_PREFIX, MOVED_PREFIX, STOP_PREFIX, STUCK_PREFIX } from "../board/ticket-reasons";
import type { Event } from "../map/fold";
import type { MapStore } from "../map/store";
import { findTicketFile } from "../ticket/files";
import { parseTicket } from "../ticket/parse";
import { ticketChecks } from "./brief";
import { proposeDecisions } from "./decision-cards";
import { fileRedFollowUp } from "./follow-up";
import { mergeTicket } from "./merge-queue";
import { type SchedTicket, schedule } from "./scheduler";
import { takeStamp } from "./stamp";
import { branchOf, releaseTicketWorktrees } from "./worktree";

const MAIN_FILE = join(import.meta.dirname, "..", "cli", "main.ts");

/** A ticket whose merge conflicts this many times in a row is parked as stuck. See #build-conflict. */
export const CONFLICT_LIMIT = 10;

export const DEFAULT_PARALLEL = 3;

/** The most tickets that build at once: the setting, or 3 when it is absent or not a whole number. */
export function parallelSetting(env: Record<string, string | undefined> = process.env): number {
  const set = Number(env.WERK_BUILD_PARALLEL);
  return Number.isInteger(set) && set >= 1 ? set : DEFAULT_PARALLEL;
}

export type RunRequest = {
  subtree: string;
  target: string;
  /** The retry cap that each build gets. */
  cap: number;
  /** The most tickets that build at once. */
  parallel: number;
  map: MapStore;
};

export type RunResult = {
  how: "finished" | "stopped" | "failed";
  reason: string;
  run: string;
  merged: string[];
  /** Each parked ticket with the reason it is stuck. */
  parked: { id: string; reason: string }[];
  /** Each ticket that waits on a parked one. */
  waiting: string[];
  /** Why the run's decisions did not all become proposed cards, when a decision was refused. */
  proposalError?: string;
};

export type RunHandle = {
  /** Asks the loop to stop: it ends its builds, moves its tickets out of building and ends the run. */
  stop: (reason: string) => void;
  done: Promise<RunResult>;
};

type Child = { id: string; pid: number; exited: Promise<number> };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Kills every process of a group. A group that is gone already is not an error. */
function killGroup(pid: number, signal: NodeJS.Signals): void {
  try {
    process.kill(-pid, signal);
  } catch {
    // ESRCH: nothing is left.
  }
}

/** The last build of a ticket in the board's order. */
function lastBuild(board: BoardState, id: string): BoardBuild | undefined {
  const builds = Object.values(board.builds ?? {}).filter((b) => b.ticket === id);
  return builds[builds.length - 1];
}

export function startRun(request: RunRequest, now: () => Date = () => new Date()): RunHandle {
  let stopReason: string | undefined;
  let wake: () => void = () => {};
  const stopped = new Promise<void>((resolve) => {
    wake = resolve;
  });
  const done = runLoop(request, now, () => stopReason, stopped);
  return {
    stop(reason) {
      stopReason ??= reason;
      wake();
    },
    done,
  };
}

async function runLoop(
  request: RunRequest,
  now: () => Date,
  stopReason: () => string | undefined,
  stopped: Promise<void>,
): Promise<RunResult> {
  const { subtree, map, target, cap, parallel } = request;
  const board = await openBoard(map.dir);
  const run = `run-${subtree.replace(/[^A-Za-z0-9]+/g, "-")}-${now().getTime().toString(36)}`;
  const logs = join(map.dir, "runs", run);
  mkdirSync(logs, { recursive: true });
  const planDir = join(map.dir, "plans", subtree);
  const prefix = `${subtree}/`;

  board.write([{ type: "run_started", run, subtree, pid: process.pid, stamp: takeStamp(map.dir) }]);

  const children = new Map<string, Child>();
  const conflicts = new Map<string, number>();
  const conflicted = new Set<string>();
  const merged: string[] = [];
  const files = new Map<string, { touches: string[]; checks: string[] }>();

  /** The touches and the checks of a ticket, read from its file once. */
  const fileOf = (id: string) => {
    const known = files.get(id);
    if (known) return known;
    const number = Number(id.slice(prefix.length));
    const file = findTicketFile(join(planDir, "tickets"), number);
    const text = file !== undefined && existsSync(file) ? readFileSync(file, "utf8") : "";
    const header = parseTicket("ticket", text).header;
    const read = {
      touches: (header.touches ?? "").split(",").filter((name) => name.trim() !== ""),
      checks: ticketChecks(text),
    };
    files.set(id, read);
    return read;
  };

  const ticketsOf = (state: BoardState): SchedTicket[] =>
    [...state.tickets.values()]
      .filter((t) => t.id.startsWith(prefix))
      .map((t) => ({
        id: t.id,
        column: t.column,
        archived: t.archived,
        marked: t.marked !== undefined,
        blockedBy: t.blockedBy,
        reason: t.reason,
        rank: t.rank,
        touches: fileOf(t.id).touches,
      }));

  const move = (id: string, to: string, reason: string): Event => ({
    type: "ticket_moved",
    id,
    to,
    reason,
  });

  /** Parks a ticket that cannot go on. A ticket in merging goes back to building first. */
  const park = (id: string, why: string) => {
    const ticket = board.read().board.tickets.get(id);
    if (!ticket || ticket.archived) return;
    const events: Event[] = [];
    if (ticket.column === "merging") events.push(move(id, "building", why));
    if (["merging", "building", "ready"].includes(ticket.column)) {
      events.push(move(id, "blocked", `${STUCK_PREFIX} ${why}`));
    }
    board.write(events);
  };

  const spawn = (id: string): Child => {
    const number = id.slice(prefix.length);
    const fd = openSync(join(logs, `ticket-${number}.log`), "a");
    try {
      const proc = Bun.spawn([process.execPath, MAIN_FILE, "build", id, "--cap", String(cap)], {
        cwd: dirname(map.dir),
        env: { ...process.env, WERK_RUN: run },
        stdin: "ignore",
        stdout: fd,
        stderr: fd,
        detached: true,
      });
      return { id, pid: proc.pid, exited: proc.exited };
    } finally {
      closeSync(fd);
    }
  };

  /** Reads how a finished build ended and parks its ticket when it is stuck. */
  const settle = (id: string, code: number) => {
    const state = board.read().board;
    const ticket = state.tickets.get(id);
    if (!ticket || ticket.archived || code === 0) return;
    const last = lastBuild(state, id);
    if (last?.ended === "archived") return;
    const why =
      last?.ended === undefined
        ? "the build process ended with no end of its own"
        : (last.reason ?? `the build ${last.ended}`);
    park(id, why);
  };

  const mergeOne = async (id: string): Promise<string | undefined> => {
    const { checks } = fileOf(id);
    const outcome = await mergeTicket({ target, branch: branchOf(id), checks });
    switch (outcome.kind) {
      case "merged":
        board.write([
          {
            type: "ticket_merged",
            id,
            commit: outcome.commit,
            base: outcome.base,
            red: outcome.red,
          },
          move(id, "done", `merged as ${outcome.commit}`),
        ]);
        merged.push(id);
        conflicts.delete(id);
        conflicted.delete(id);
        // One follow-up ticket holds every red check of this merge. See #build-merge-red.
        if (outcome.reds.length > 0) {
          try {
            const filed = await fileRedFollowUp({
              mapDir: map.dir,
              source: id,
              reds: outcome.reds,
            });
            if (!filed.filed) console.error(`no follow-up for ${id}: ${filed.reason}`);
          } catch (error) {
            console.error(`no follow-up for ${id}: ${(error as Error).message}`);
          }
        }
        return undefined;
      case "conflict": {
        const count = (conflicts.get(id) ?? 0) + 1;
        conflicts.set(id, count);
        conflicted.add(id);
        if (count >= CONFLICT_LIMIT) {
          park(id, `the merge conflicted ${count} times in a row`);
        } else {
          board.write([move(id, "building", `${CONFLICT_PREFIX} ${outcome.output}`)]);
        }
        return undefined;
      }
      case "moved":
        conflicted.add(id);
        board.write([move(id, "building", `${MOVED_PREFIX} ${outcome.base} during the merge`)]);
        return undefined;
      case "blocked":
        return outcome.reason;
      case "broken":
        return `the merge of ${id} broke: ${outcome.reason}`;
    }
  };

  const endChildren = async () => {
    const killed = [...children.keys()];
    for (const child of children.values()) killGroup(child.pid, "SIGTERM");
    const all = Promise.all([...children.values()].map((c) => c.exited));
    const timeout = sleep(5000).then(() => "timeout" as const);
    if ((await Promise.race([all, timeout])) === "timeout") {
      for (const child of children.values()) killGroup(child.pid, "SIGKILL");
      await all;
    }
    children.clear();
    for (const id of killed) await releaseTicketWorktrees(target, id);
  };

  // A build that an earlier run killed left its worktree on the ticket's branch; a new build needs the branch.
  for (const ticket of board.read().board.tickets.values()) {
    if (ticket.id.startsWith(prefix) && ticket.column === "building") {
      await releaseTicketWorktrees(target, ticket.id);
    }
  }

  // The run's digest: each parked ticket, and each ticket that waits on one.
  const digest = () => {
    const final = board.read().board;
    const mine = [...final.tickets.values()].filter((t) => t.id.startsWith(prefix));
    const parked = mine
      .filter((t) => t.column === "blocked" && t.reason.startsWith(STUCK_PREFIX))
      .map((t) => ({ id: t.id, reason: t.reason.slice(STUCK_PREFIX.length).trim() }));
    // A ticket waits on a parked one when a chain of blockers leads to it.
    const holdsUp = new Set(parked.map((p) => p.id));
    for (let grew = true; grew; ) {
      grew = false;
      for (const t of mine) {
        if (!holdsUp.has(t.id) && t.blockedBy.some((b) => holdsUp.has(b))) {
          holdsUp.add(t.id);
          grew = true;
        }
      }
    }
    const stuck = new Set(parked.map((p) => p.id));
    const waiting = mine.filter((t) => holdsUp.has(t.id) && !stuck.has(t.id)).map((t) => t.id);
    return { parked, waiting };
  };

  let how: RunResult["how"] = "finished";
  let reason = "every ticket is merged, parked or waits on a parked ticket";
  try {
    for (;;) {
      const asked = stopReason();
      if (asked !== undefined) {
        how = "stopped";
        reason = asked;
        break;
      }
      const state = board.read().board;
      const next = schedule({
        tickets: ticketsOf(state),
        active: [...children.keys()],
        cap: parallel,
        conflicted: [...conflicted],
      });
      if (next.release.length > 0) {
        board.write(next.release.map((id) => move(id, "ready", "every blocker has merged")));
        continue;
      }
      const [toMerge] = next.merge;
      if (toMerge !== undefined) {
        const broke = await mergeOne(toMerge);
        if (broke !== undefined) {
          how = "failed";
          reason = broke;
          break;
        }
        continue;
      }
      for (const id of next.start) children.set(id, spawn(id));
      if (next.finished) break;
      if (children.size === 0) {
        reason = "nothing can start";
        break;
      }
      const exit = Promise.race(
        [...children.values()].map((c) => c.exited.then((code) => ({ id: c.id, code }))),
      );
      const event = await Promise.race([exit, stopped.then(() => undefined)]);
      if (event !== undefined) {
        children.delete(event.id);
        settle(event.id, event.code);
      }
    }
  } catch (error) {
    how = "failed";
    reason = `the run broke: ${(error as Error).message}`;
  } finally {
    await endChildren();
    // A loop that stops for any reason leaves nothing in building or merging.
    for (const ticket of board.read().board.tickets.values()) {
      if (!ticket.id.startsWith(prefix) || ticket.archived) continue;
      if (ticket.column !== "building" && ticket.column !== "merging") continue;
      try {
        board.write([move(ticket.id, "ready", `${STOP_PREFIX} ${reason}`)]);
      } catch {
        // A refused move leaves the ticket where it is; the next run reads it as left over.
      }
    }
    const { parked, waiting } = digest();
    board.write([{ type: "run_ended", run, how, reason, parked, waiting }]);
  }

  // Each decision of the run becomes a proposed card now that the run has ended. See #build-decision-card.
  let proposalError: string | undefined;
  try {
    await proposeDecisions(map, (ticket) => ticket.startsWith(prefix));
  } catch (error) {
    proposalError = (error as Error).message;
  }
  const { parked, waiting } = digest();
  return { how, reason, run, merged, parked, waiting, ...(proposalError ? { proposalError } : {}) };
}
