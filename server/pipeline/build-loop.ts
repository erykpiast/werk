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
import { type BriefCard, buildBrief, type DecidedCard, failureText, ticketChecks } from "./brief";
import { recordCheck, runCheck } from "./check-run";
import {
  carry,
  closureCards,
  criteriaOf,
  type GradedLine,
  gradeFailureText,
  gradeLines,
  lastGradeOf,
  obligationRecord,
} from "./grade";
import { gradeCandidate } from "./grader";
import { openPipelineLog } from "./log";
import { portEnv, treePorts } from "./ports";
import { blockingFindings, type Finding, REVIEW_LIMIT, reviewFailureText } from "./review";
import { reviewCandidate } from "./reviewer";
import { takeStamp } from "./stamp";
import { authorSteps } from "./step-author";
import { mergeTip } from "./tip-in";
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
  result: "green" | "capped" | "broken" | "archived";
  reason: string;
  branch?: string;
  passes: number;
};

/** How often the builder loop reads the board for an archive of its ticket. See #build-archive-ends. */
function archivePollMs(): number {
  const set = Number(process.env.WERK_ARCHIVE_POLL_MS);
  return Number.isFinite(set) && set > 0 ? set : 1000;
}

/** Red passes that no code caused end the build at this many. See #build-retry-cap. */
const FREE_PASS_LIMIT = 6;

/** A ticket whose merge of the tip conflicts this many times in a row stops. See #build-conflict. */
const MERGE_CONFLICT_LIMIT = 10;

const ARCHIVED: Omit<BuildOutcome, "passes"> = {
  result: "archived",
  reason: "the ticket was archived",
};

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

/** The id and title of every decided card of the map, ghosts left out. */
function decidedCards(map: MapState): DecidedCard[] {
  return [...map.nodes.values()]
    .filter((node) => node.kind === "card" && !node.ghost && node.status === "decided")
    .map(({ id, title }) => ({ id, title }));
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

  // A ticket with no make check has nothing to give a verdict, so it must never end green.
  const checks = ticketChecks(request.ticketText);
  if (checks.length === 0) {
    return { result: "broken", reason: "the ticket names no make check", passes: 0 };
  }

  const opened = await openWorktree(request.target, ticketId);
  if (!opened.ok) return { result: "broken", reason: opened.reason, passes: 0 };
  const { worktree } = opened;
  const ports = treePorts.allocate(worktree.path);
  const numbers = numbersOf(parseTicket("ticket", request.ticketText).header.stories) ?? [];
  const stories = storyLines(request.specText, numbers);
  const project = {
    WERK_LOG: join(map.dir, LOG_FILE),
    WERK_BOARD: board.path,
    WERK_PIPELINE: pipeline.path,
  };
  let failure: string | undefined;
  let passes = 0;
  // Red passes that cost the cap, and merges of the tip that conflicted in a row. See #build-conflict.
  let counted = 0;
  let conflicts = 0;
  // Red passes whose record blames no code: a grader that gave no readable answer.
  let free = 0;
  // Reviews started in this build; the limit ends them. See #pipe-review-limit.
  let reviews = 0;
  // The grade before the next one: the ticket's last grade at first, then each grade of this build.
  let earlier: GradedLine[] = lastGradeOf(board.read().board, ticketId);
  const criteria = criteriaOf(request.ticketText);
  const cited = (parseTicket("ticket", request.ticketText).header.cites ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter((id) => id !== "");
  // The step author starts beside the first builder pass. Its steps stay in the store, out of the brief.
  const startFolded = map.read().map;
  let authorLive: { stop: () => void } | undefined;
  const authoring = authorSteps({
    mapDir: map.dir,
    ticketId,
    ticketText: request.ticketText,
    cards: citedCards(startFolded, request.ticketText),
    decidedCards: decidedCards(startFolded),
    run: buildId,
    onStart: (agent) => {
      authorLive = agent;
    },
  });
  const isArchived = () => board.read().board.tickets.get(ticketId)?.archived === true;
  // Every second the loop reads the board; an archive stops the running agent at once.
  let live: { stop: () => void } | undefined;
  let archived = false;
  const watch = setInterval(() => {
    if (archived || !isArchived()) return;
    archived = true;
    live?.stop();
    authorLive?.stop();
  }, archivePollMs());
  const stopped = (commit?: string) => {
    board.write([
      {
        type: "pass_recorded",
        build: buildId,
        pass: passes,
        result: "stopped",
        stoppedBy: "archive",
        ...(commit === undefined ? {} : { commit }),
        at: new Date().toISOString(),
      },
    ]);
    return { ...ARCHIVED, branch: worktree.branch, passes };
  };
  try {
    for (;;) {
      passes += 1;
      if (archived || isArchived()) return stopped();
      const folded = map.read().map;
      const prompt = buildBrief({
        ticketText: request.ticketText,
        storyLines: stories,
        cards: citedCards(folded, request.ticketText),
        checks,
        obligation,
        ticketId,
        decidedCards: decidedCards(folded),
        decisions: board.read().board.decisions ?? [],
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
        baseEnv: { ...process.env, ...portEnv(ports), WERK_BUILD: buildId },
        onStart(agent) {
          live = agent;
          if (archived) agent.stop();
        },
        map: {
          cards: [...folded.nodes.values()]
            .filter((node) => node.kind === "card")
            .map(({ id, title, status, parent, ghost }) => ({ id, title, status, parent, ghost })),
        },
      });

      live = undefined;
      // A stopped pass commits nothing and runs no check.
      if (archived || isArchived()) return stopped();

      const commit = await commitPass(worktree, ticketId, passes);
      if (!commit.ok)
        return { result: "broken", reason: commit.reason, branch: worktree.branch, passes };

      // The main line's tip goes in before any check, so the checks see the merged tree.
      const tip = await mergeTip(worktree);
      if (tip.kind === "broken") {
        return { result: "broken", reason: tip.reason, branch: worktree.branch, passes };
      }
      if (tip.kind === "conflict") {
        conflicts += 1;
        board.write([
          {
            type: "pass_recorded",
            build: buildId,
            pass: passes,
            result: "red",
            commit: commit.commit,
            at: new Date().toISOString(),
          },
        ]);
        failure = failureText("the merge of the main line's tip conflicted", tip.output);
        if (conflicts >= MERGE_CONFLICT_LIMIT) {
          return {
            result: "capped",
            reason: `the merge conflicted ${conflicts} times in a row; conflicted files: ${tip.files.join(", ")}`,
            branch: worktree.branch,
            passes,
          };
        }
        continue;
      }
      conflicts = 0;

      // The loop's own run of the checks is the verdict, whatever the agent claims.
      let red: { target: string; output: string } | undefined;
      for (const target of checks) {
        const outcome = await runCheck({ target, tree: worktree.path, ports });
        recordCheck(pipeline, { run: buildId, stepId: `${buildId}-p${passes}-${target}` }, outcome);
        if (archived || isArchived()) return stopped(commit.commit);
        if (outcome.result === "red") {
          red = { target, output: outcome.output };
          break;
        }
      }
      if (archived || isArchived()) return stopped(commit.commit);
      if (red) {
        board.write([
          {
            type: "pass_recorded",
            build: buildId,
            pass: passes,
            result: "red",
            commit: commit.commit,
            at: new Date().toISOString(),
          },
        ]);
      } else {
        // The checks are green, so a read-only grader scores the diff. See #pipe-grader.
        const folded = map.read().map;
        const closure = closureCards(folded, cited);
        const graded = await gradeCandidate({
          worktree,
          mapDir: map.dir,
          run: buildId,
          ticketText: request.ticketText,
          storyLines: stories,
          criteria,
          closure,
          decisions: board.read().board.decisions ?? [],
          obligation: obligationRecord(
            folded.obligations?.[obligation],
            board.read().board.decisions ?? [],
            buildId,
          ),
          wantsAdvice: folded.obligations?.[obligation]?.closed?.how === "followed",
          lines: gradeLines(criteria, closure),
          earlier,
          baseEnv: { ...process.env, ...portEnv(ports), WERK_BUILD: buildId },
          onStart(agent) {
            live = agent;
            if (archived) agent.stop();
          },
        });
        live = undefined;
        if (archived || isArchived()) return stopped(commit.commit);
        const at = new Date().toISOString();
        if (graded.kind === "defect") {
          board.write([
            {
              type: "pass_recorded",
              build: buildId,
              pass: passes,
              result: "red",
              cause: "judge-defect",
              commit: commit.commit,
              at,
            },
          ]);
          free += 1;
          failure = failureText("the grader gave no readable answer", graded.reason);
          if (free >= FREE_PASS_LIMIT) {
            return {
              result: "capped",
              reason: `the grader gave no readable answer on ${free} passes: ${graded.reason}`,
              branch: worktree.branch,
              passes,
            };
          }
          continue;
        }
        const failed = graded.grade.lines.filter((line) => !line.pass);
        // One reviewer reads a candidate whose checks and grade are green, at most twice per build.
        let review: Finding[] | undefined;
        if (failed.length === 0 && reviews < REVIEW_LIMIT) {
          reviews += 1;
          review = await reviewCandidate({
            worktree,
            mapDir: map.dir,
            run: buildId,
            ticketText: request.ticketText,
            baseEnv: { ...process.env, ...portEnv(ports), WERK_BUILD: buildId },
            onStart(agent) {
              live = agent;
              if (archived) agent.stop();
            },
          });
          live = undefined;
          if (archived || isArchived()) return stopped(commit.commit);
        }
        const blocking = review ? blockingFindings(review) : [];
        board.write([
          {
            type: "pass_recorded",
            build: buildId,
            pass: passes,
            result: failed.length > 0 || blocking.length > 0 ? "red" : "green",
            ...(failed.length > 0
              ? { cause: "judge" }
              : blocking.length > 0
                ? { cause: "review" }
                : {}),
            grade: graded.grade,
            ...(review ? { review: { findings: review } } : {}),
            commit: commit.commit,
            at,
          },
        ]);
        earlier = carry(earlier, graded.grade);
        if (blocking.length > 0) {
          failure = reviewFailureText(review ?? []);
          counted += 1;
          if (counted >= request.cap) {
            return {
              result: "capped",
              reason: `the reviewer still blocks with ${blocking.length} finding(s) after ${counted} red passes, the retry cap (${request.cap})`,
              branch: worktree.branch,
              passes,
            };
          }
          continue;
        }
        if (failed.length === 0) {
          return {
            result: "green",
            reason: "the checks and the grader are green",
            branch: worktree.branch,
            passes,
          };
        }
        failure = gradeFailureText(graded.grade);
        counted += 1;
        if (counted >= request.cap) {
          return {
            result: "capped",
            reason: `the grader still fails ${failed.map((l) => l.id).join(", ")} after ${counted} red passes, the retry cap (${request.cap})`,
            branch: worktree.branch,
            passes,
          };
        }
        continue;
      }
      failure = failureText(`make ${red.target} failed`, red.output);
      counted += 1;
      if (counted >= request.cap) {
        return {
          result: "capped",
          reason: `the checks are still red after ${counted} red passes, the retry cap (${request.cap}); last failure: make ${red.target}`,
          branch: worktree.branch,
          passes,
        };
      }
    }
  } finally {
    if (archived || isArchived()) authorLive?.stop();
    await authoring;
    clearInterval(watch);
    treePorts.release(worktree.path);
    await removeWorktree(worktree);
  }
}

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
    // A restored ticket of an archived build is still in building, with no session: no move is needed.
    ...(board.read().board.tickets.get(ticketId)?.column === "building"
      ? []
      : [{ type: "ticket_moved", id: ticketId, to: "building", reason: `build ${build}` }]),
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
    // An archived ticket keeps its column and does not move until it is restored.
    ...(outcome.result === "archived"
      ? []
      : [
          outcome.result === "green"
            ? {
                type: "ticket_moved",
                id: ticketId,
                to: "merging",
                reason: `green on branch ${outcome.branch}`,
              }
            : { type: "ticket_moved", id: ticketId, to: "ready", reason: outcome.reason },
        ]),
  ]);
  return { ...outcome, build };
}
