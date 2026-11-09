// The builder loop of one ticket: fresh passes in one worktree until the ticket's checks are green,
// the retry cap is reached, or the build breaks. See #build-ticket, #build-stateless,
// #build-implement and #build-column-live.
import { join } from "node:path";
import { runAgent } from "../agent/runner";
import { openBoard } from "../board/store";
import type { MapState } from "../map/fold";
import { LOG_FILE, type MapStore } from "../map/store";
import { numbersOf, parseTicket } from "../ticket/parse";
import { storyLines } from "../ticket/spec";
import { type BriefCard, buildBrief, failureText, ticketChecks } from "./brief";
import { recordCheck, runCheck } from "./check-run";
import { CAUSE_INFRA } from "./check-verdict";
import { openPipelineLog } from "./log";
import { portEnv, treePorts } from "./ports";
import { takeStamp } from "./stamp";
import { commitPass, openWorktree, removeWorktree } from "./worktree";

export type BuildRequest = {
  ticketId: string;
  target: string;
  /** The retry cap: the number of red passes that ends the build. */
  cap: number;
  map: MapStore;
  ticketText: string;
  specText: string;
};

export type BuildOutcome = {
  result: "green" | "capped" | "broken";
  reason: string;
  branch?: string;
  passes: number;
};

/** A red pass whose check could not judge the code costs the ticket nothing, up to this many. */
export const FREE_PASSES = 6;

function citedCards(map: MapState, ticketText: string): BriefCard[] {
  const ids = (parseTicket("ticket", ticketText).header.cites ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter((id) => id !== "");
  const cards: BriefCard[] = [];
  for (const id of ids) {
    const node = map.nodes.get(id);
    if (node?.kind !== "card" || node.ghost) continue;
    const rejected = map.links
      .filter((link) => link.type === "alternative_to" && link.to === id)
      .flatMap((link) => {
        const option = map.nodes.get(link.from);
        return option?.kind === "option"
          ? [{ title: option.title, whyNot: option.whyNot ?? "" }]
          : [];
      });
    cards.push({ id, title: node.title, why: node.why, body: node.body, rejected });
  }
  return cards;
}

/** The build's own record of what the fold shows: the id of one build. */
export function newBuildId(ticketId: string, now: Date): string {
  const slug = ticketId.replace(/[^A-Za-z0-9]+/g, "-");
  return `${slug}-${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

/** Runs the loop to its end. The board and the obligation are written by the caller before it starts. */
async function runBuilderLoop(
  request: BuildRequest,
  buildId: string,
  obligation: string,
): Promise<BuildOutcome> {
  const { ticketId, map } = request;
  const board = await openBoard(map.dir);
  const pipeline = openPipelineLog(map.dir);

  const opened = await openWorktree(request.target, ticketId);
  if (!opened.ok) return { result: "broken", reason: opened.reason, passes: 0 };
  const { worktree } = opened;
  const ports = treePorts.allocate(worktree.path);
  const checks = ticketChecks(request.ticketText);
  const numbers = numbersOf(parseTicket("ticket", request.ticketText).header.stories) ?? [];
  const stories = storyLines(request.specText, numbers);
  const project = {
    WERK_LOG: join(map.dir, LOG_FILE),
    WERK_BOARD: board.path,
    WERK_PIPELINE: pipeline.path,
  };
  let failure: string | undefined;
  let passes = 0;
  let spent = 0;
  let free = 0;
  try {
    for (;;) {
      passes += 1;
      const folded = map.read().map;
      const prompt = buildBrief({
        ticketText: request.ticketText,
        storyLines: stories,
        cards: citedCards(folded, request.ticketText),
        checks,
        obligation,
        ports,
        failure,
      });
      await runAgent({
        role: "builder",
        cwd: worktree.path,
        prompt,
        run: buildId,
        mapDir: map.dir,
        project,
        baseEnv: { ...process.env, ...portEnv(ports) },
        map: {
          cards: [...folded.nodes.values()]
            .filter((node) => node.kind === "card")
            .map(({ id, title, status, parent, ghost }) => ({ id, title, status, parent, ghost })),
        },
      });

      const commit = await commitPass(worktree, ticketId, passes);
      if (!commit.ok)
        return { result: "broken", reason: commit.reason, branch: worktree.branch, passes };

      // The loop's own run of the checks is the verdict, whatever the agent claims.
      let red: { target: string; infra: boolean; output: string } | undefined;
      for (const target of checks) {
        const outcome = await runCheck({ target, tree: worktree.path, ports });
        recordCheck(pipeline, { run: buildId, stepId: `${buildId}-p${passes}-${target}` }, outcome);
        if (outcome.result === "red") {
          red = { target, infra: outcome.cause === CAUSE_INFRA, output: outcome.output };
          break;
        }
      }
      board.write([
        {
          type: "pass_recorded",
          build: buildId,
          pass: passes,
          result: red ? "red" : "green",
          commit: commit.commit,
          at: new Date().toISOString(),
        },
      ]);
      if (!red) {
        return { result: "green", reason: "the checks are green", branch: worktree.branch, passes };
      }
      if (red.infra) free += 1;
      else spent += 1;
      failure = failureText(`make ${red.target} failed`, red.output);
      if (spent >= request.cap) {
        return {
          result: "capped",
          reason: `the checks are still red after ${spent} red passes, the retry cap (${request.cap}); last failure: make ${red.target}`,
          branch: worktree.branch,
          passes,
        };
      }
      if (free >= FREE_PASSES) {
        return {
          result: "broken",
          reason: `${free} passes failed because a check could not run: make ${red.target}`,
          branch: worktree.branch,
          passes,
        };
      }
    }
  } finally {
    treePorts.release(worktree.path);
    await removeWorktree(worktree);
  }
}

const NO_COST = { usd: 0, tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };

/**
 * Builds one ticket. The start, the move to building and the obligation are written before the first
 * builder launches. A refusal of the start or the move throws and writes nothing. The end moves the
 * ticket out of building: to merging when green, to ready otherwise.
 */
export async function runBuild(
  request: BuildRequest,
  now: () => Date = () => new Date(),
): Promise<BuildOutcome & { build: string }> {
  const { ticketId, map } = request;
  const board = await openBoard(map.dir);
  const pipeline = openPipelineLog(map.dir);
  const build = newBuildId(ticketId, now());
  const obligation = `build-${build}`;
  const at = () => now().toISOString();

  const stamp = takeStamp(map.dir);
  board.write([
    {
      type: "build_started",
      build,
      id: ticketId,
      pid: process.pid,
      cap: request.cap,
      stamp,
      at: at(),
    },
    { type: "ticket_moved", id: ticketId, to: "building", reason: `build ${build}` },
  ]);
  const started = now().getTime();
  pipeline.write([
    { type: "step_started", run: build, stepId: build, step: "build", at: at(), stamp },
  ]);

  let outcome: BuildOutcome;
  try {
    const cards = (parseTicket("ticket", request.ticketText).header.cites ?? "")
      .split(",")
      .map((id) => id.trim())
      .filter((id) => id !== "");
    map.write([{ type: "obligation_opened", id: obligation, build, ticket: ticketId, cards }]);
    outcome = await runBuilderLoop(request, build, obligation);
  } catch (error) {
    outcome = {
      result: "broken",
      reason: `the build broke: ${(error as Error).message}`,
      passes: 0,
    };
  }

  board.write([
    {
      type: "build_ended",
      build,
      result: outcome.result,
      reason: outcome.reason,
      branch: outcome.branch,
      at: at(),
    },
    outcome.result === "green"
      ? {
          type: "ticket_moved",
          id: ticketId,
          to: "merging",
          reason: `green on branch ${outcome.branch}`,
        }
      : { type: "ticket_moved", id: ticketId, to: "ready", reason: outcome.reason },
  ]);
  pipeline.write([
    {
      type: "step_ended",
      run: build,
      stepId: build,
      at: at(),
      wallMs: now().getTime() - started,
      cost: NO_COST,
      ...(outcome.result === "green"
        ? { result: "green" }
        : { result: "red", gate: "build", cause: outcome.result }),
    },
  ]);
  return { ...outcome, build };
}
