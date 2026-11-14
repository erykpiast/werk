// The merge loop of one run: it builds the tickets of a planned subtree, up to a few at once, and
// merges each green one onto the main line, one at a time. See #build-merge, #build-parallel,
// #build-stuck-park and #build-column-live.
import { closeSync, existsSync, mkdirSync, openSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { BoardBuild, BoardState, DigestSection } from "../board/fold";
import { openBoard } from "../board/store";
import { CONFLICT_PREFIX, MOVED_PREFIX, STOP_PREFIX, STUCK_PREFIX } from "../board/ticket-reasons";
import type { Event } from "../map/fold";
import type { MapStore } from "../map/store";
import { findTicketFile } from "../ticket/files";
import { parseTicket } from "../ticket/parse";
import { ticketChecks } from "./brief";
import { ticketTotals } from "./budget-line";
import { proposeDecisions } from "./decision-cards";
import { runFinalHeldOut } from "./final-held-out";
import { fileRedFollowUp } from "./follow-up";
import { readMainLine } from "./git";
import { openPipelineLog } from "./log";
import { readMachineFacts } from "./machine-facts";
import { HEALTH_POLL_MS, isHealthy, type MachineFacts } from "./machine-health";
import { mergeTicket } from "./merge-queue";
import { endedOutsideCode, OUTSIDE_LIMIT } from "./outside-code";
import { budgetReason, budgetSpent, spentOnFinished } from "./run-budget";
import { buildDigest, type FinalHeldOut, waitingOn } from "./run-digest";
import { measuresOf } from "./run-measures";
import type { ReviewGroup } from "./run-review";
import { reviewRun } from "./run-review-run";
import { type SchedTicket, schedule } from "./scheduler";
import { takeStamp } from "./stamp";
import { storiesReader } from "./ticket-stories";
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
  /** The plan whose process starts this run, when a plan call runs it in the same process. */
  plan?: string;
  /** The run's budget in dollars; absent for a run with no budget. See #build-run-budget. */
  budget?: number;
  /** Reads the facts of the machine; the default reads the real one. */
  machine?: () => Promise<MachineFacts>;
  /** How long to wait between health checks, in milliseconds. */
  healthPollMs?: number;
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
  /** Each ticket that was never built: not done, not parked and not waiting on a parked one. */
  unbuilt: string[];
  /** Why the run's decisions did not all become proposed cards, when a decision was refused. */
  proposalError?: string;
  /** The run review's cards in thematic groups, for the digest. See #build-run-review. */
  review?: ReviewGroup[];
  /** The digest that G2 opened on; absent when the run did not end by itself. See #build-run-digest. */
  digest?: DigestSection[];
  /** Why G2 did not open on a run that finished, when the digest or the gate failed. */
  gateError?: string;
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
  const { subtree, map, target, cap, parallel, budget } = request;
  const readMachine = request.machine ?? readMachineFacts;
  const healthPollMs = request.healthPollMs ?? HEALTH_POLL_MS;
  const board = await openBoard(map.dir);
  const run = `run-${subtree.replace(/[^A-Za-z0-9]+/g, "-")}-${now().getTime().toString(36)}`;
  const logs = join(map.dir, "runs", run);
  mkdirSync(logs, { recursive: true });
  const planDir = join(map.dir, "plans", subtree);
  const prefix = `${subtree}/`;

  const stamp = takeStamp(map.dir);
  board.write([
    {
      type: "run_started",
      run,
      subtree,
      pid: process.pid,
      stamp,
      ...(request.plan === undefined ? {} : { plan: request.plan }),
    },
  ]);

  const children = new Map<string, Child>();
  const conflicts = new Map<string, number>();
  const conflicted = new Set<string>();
  const merged: string[] = [];
  /** How often each ticket's builds ended outside its code in this run. See #build-watchdog. */
  const outside = new Map<string, number>();
  /** Tickets whose next build waits for a healthy machine. */
  const awaitHealth = new Set<string>();
  const pipeline = openPipelineLog(map.dir);
  const knownBuilds = new Set(Object.keys(board.read().board.builds ?? {}));
  /** The pipeline steps that existed before this run, so the digest's measures read only its own. */
  const stepKey = (s: { run: string; stepId: string }) => `${s.run}\n${s.stepId}`;
  const knownSteps = new Set(pipeline.read().steps.map(stepKey));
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

  /** Counts an end outside the code: the ticket waits for a healthy machine, and parks at the limit. */
  const endOutside = (id: string, why: string) => {
    const count = (outside.get(id) ?? 0) + 1;
    outside.set(id, count);
    if (count >= OUTSIDE_LIMIT) {
      park(id, `${count} builds ended outside the code; the last: ${why}`);
      return;
    }
    const ticket = board.read().board.tickets.get(id);
    if (ticket?.column === "merging") board.write([move(id, "building", why)]);
    awaitHealth.add(id);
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
    if (endedOutsideCode(last?.ended, last?.reason)) {
      endOutside(id, why);
      return;
    }
    park(id, why);
  };

  /** What the builds of this run that have ended cost. */
  const spentSoFar = (): number => {
    const finished = new Set(
      Object.entries(board.read().board.builds ?? {})
        .filter(([build, b]) => !knownBuilds.has(build) && b.ended !== undefined)
        .map(([build]) => build),
    );
    return spentOnFinished(pipeline.read().steps, finished);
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
        // Only a missing main line stops the run; any other break parks the ticket. See #build-watchdog.
        if (outcome.missing) return `the merge of ${id} broke: ${outcome.reason}`;
        // Git failing under load ends outside the code: wait for a healthy machine and merge again.
        if (endedOutsideCode("broken", outcome.reason)) {
          endOutside(id, `the merge broke: ${outcome.reason}`);
          return undefined;
        }
        park(id, `the merge broke: ${outcome.reason}`);
        return undefined;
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
    const unbuilt = mine
      .filter((t) => !t.archived && t.column !== "done" && !holdsUp.has(t.id))
      .map((t) => t.id);
    const tickets = mine.map((t) => ({ id: t.id, blockedBy: t.blockedBy }));
    const waitingBy = Object.fromEntries(parked.map((p) => [p.id, waitingOn(tickets, p.id)]));
    return { parked, waiting, unbuilt, waitingBy };
  };

  /** A pause that a stop or an exit cuts short. */
  const pause = (ms: number) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const done = new Promise<"tick">((resolve) => {
      timer = setTimeout(() => resolve("tick"), ms);
    });
    return { done, cancel: () => clearTimeout(timer) };
  };

  let how: RunResult["how"] = "finished";
  let reason = "every ticket is merged, parked or waits on a parked ticket";
  let overBudget = false;
  let budgetWhy = "";
  let finalHeldOut: FinalHeldOut = { ran: false, reason: "the run did not end by itself" };
  try {
    for (;;) {
      const asked = stopReason();
      if (asked !== undefined) {
        how = "stopped";
        reason = asked;
        break;
      }
      const main = await readMainLine({ cwd: target });
      if (main.kind === "missing-branch") {
        how = "failed";
        reason = `the target ${target} has no main line`;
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
      let starts = next.start;
      // Past the budget no new build starts; the builds in flight finish and merge. See #build-run-budget.
      if (starts.length > 0 && budget !== undefined && !overBudget) {
        const spent = spentSoFar();
        if (budgetSpent(spent, budget)) {
          overBudget = true;
          budgetWhy = budgetReason(spent, budget);
        }
      }
      if (overBudget) starts = [];
      // A ticket whose build ended outside its code waits for a healthy machine. See #build-watchdog.
      let waitingForHealth = false;
      const held = starts.filter((id) => awaitHealth.has(id));
      if (held.length > 0 && !isHealthy(await readMachine())) {
        waitingForHealth = true;
        starts = starts.filter((id) => !awaitHealth.has(id));
      }
      for (const id of starts) {
        awaitHealth.delete(id);
        children.set(id, spawn(id));
      }
      if (next.finished) break;
      if (children.size === 0 && !waitingForHealth) {
        reason = overBudget ? budgetWhy : "nothing can start";
        break;
      }
      const exit = Promise.race(
        [...children.values()].map((c) => c.exited.then((code) => ({ id: c.id, code }))),
      );
      const tick = waitingForHealth ? pause(healthPollMs) : undefined;
      const event = await Promise.race([
        exit,
        stopped.then(() => undefined),
        ...(tick ? [tick.done.then(() => undefined)] : []),
      ]);
      tick?.cancel();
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
    // Nothing more can build or merge: the whole held-out set runs once on the final tree. It files nothing.
    if (how === "finished") {
      try {
        const ids = [...board.read().board.tickets.values()]
          .filter((t) => t.id.startsWith(prefix) && !t.archived)
          .map((t) => t.id);
        finalHeldOut = await runFinalHeldOut({ target, mapDir: map.dir, tickets: ids });
      } catch (error) {
        finalHeldOut = { ran: false, reason: `the run broke: ${(error as Error).message}` };
      }
    }
    const { parked, waiting, unbuilt } = digest();
    board.write([{ type: "run_ended", run, how, reason, parked, waiting, unbuilt }]);
  }

  // Each decision of the run becomes a proposed card now that the run has ended. See #build-decision-card.
  let proposalError: string | undefined;
  let proposed: string[] = [];
  try {
    proposed = await proposeDecisions(map, (ticket) => ticket.startsWith(prefix));
  } catch (error) {
    proposalError = (error as Error).message;
  }
  // Before G2 opens, a review agent reworks the proposed cards. A review that breaks never fails the run.
  let review: ReviewGroup[] | undefined;
  try {
    review = (await reviewRun(map, run, proposed))?.groups;
  } catch {
    review = undefined;
  }
  const { parked, waiting, unbuilt, waitingBy } = digest();

  // A run that ended by itself writes its digest and opens G2 on it. See #build-run-digest.
  let sections: DigestSection[] | undefined;
  let gateError: string | undefined;
  if (how === "finished") {
    try {
      const state = board.read().board;
      const steps = pipeline.read().steps;
      const runBuilds = new Set(
        Object.entries(state.builds ?? {})
          .filter(([id, b]) => !knownBuilds.has(id) && b.ticket.startsWith(prefix))
          .map(([id]) => id),
      );
      const inRun = (build: string | undefined) => build === undefined || runBuilds.has(build);
      const buildsOfRun = Object.fromEntries(
        [...runBuilds].map((id) => [id, { ticket: state.builds?.[id]?.ticket ?? "" }]),
      );
      const usd = ticketTotals(steps, buildsOfRun);
      const passes = (state.passLog ?? []).filter(
        (p) => p.ticket.startsWith(prefix) && inRun(p.build),
      );
      const maskedRed = merged.flatMap((ticket) => {
        const tests = [
          ...new Set(
            passes
              .filter((p) => p.ticket === ticket && p.result === "green")
              .flatMap((p) => p.masked ?? []),
          ),
        ];
        return tests.length === 0 ? [] : [{ ticket, tests }];
      });
      const main = await readMainLine({ cwd: target });
      const commit = main.kind === "found" ? main.sha : finalHeldOut.ran ? finalHeldOut.commit : "";
      sections = buildDigest({
        questions: (state.questions ?? []).filter(
          (q) => q.ticket.startsWith(prefix) && inRun(q.build),
        ),
        parked,
        waitingOn: waitingBy,
        decisions: (state.decisions ?? []).filter(
          (d) => d.ticket.startsWith(prefix) && inRun(d.build),
        ),
        rulings: (state.rulings ?? []).filter((r) => r.ticket.startsWith(prefix) && inRun(r.build)),
        ...(review ? { review } : {}),
        merged: merged.map((id) => ({
          id,
          passes: passes.filter((p) => p.ticket === id).length,
          usd: usd.get(id) ?? 0,
        })),
        unbuilt,
        ...(overBudget ? { unbuiltReason: budgetWhy } : {}),
        maskedRed,
        heldOut: finalHeldOut,
        stamp,
        measures: measuresOf({
          board: state,
          steps: steps.filter((s) => !knownSteps.has(stepKey(s))),
          stories: storiesReader(map.dir),
          builds: runBuilds,
        }),
      });
      board.write([{ type: "gate_opened", gate: "G2", run, subtree, commit, sections }]);
    } catch (error) {
      sections = undefined;
      gateError = (error as Error).message;
    }
  }
  return {
    how,
    reason,
    run,
    merged,
    parked,
    waiting,
    unbuilt,
    ...(proposalError ? { proposalError } : {}),
    ...(review ? { review } : {}),
    ...(sections ? { digest: sections } : {}),
    ...(gateError ? { gateError } : {}),
  };
}
