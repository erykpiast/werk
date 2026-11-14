// The builder loop of one ticket: fresh passes in one worktree until the ticket's checks are green,
// the retry cap is reached, or the build breaks. See #build-ticket, #build-stateless,
// #build-implement and #build-column-live.
import { join } from "node:path";
import { runAgent } from "../agent/runner";
import type { BoardCause, GapDecision } from "../board/fold";
import { openBoard } from "../board/store";
import { CONFLICT_PREFIX, MOVED_PREFIX } from "../board/ticket-reasons";
import type { MapState } from "../map/fold";
import { LOG_FILE, type MapStore } from "../map/store";
import { numbersOf, parseTicket } from "../ticket/parse";
import { storyLines } from "../ticket/spec";
import { disputedLines, disputePrompt, gapPrompt, sameAreaTwice } from "./arbiter";
import { answerGap, ruleDispute } from "./arbiter-run";
import { baseResult } from "./baseline";
import { compareToBase, notComparable } from "./baseline-compare";
import { type BriefCard, buildBrief, type DecidedCard, failureText, ticketChecks } from "./brief";
import { budgetLines, budgetSettings, standingOfCost, ticketTotals } from "./budget-line";
import { FREE_PASS_LIMIT, standing, ticketPasses } from "./cap-counter";
import { recordCheck, runCheck } from "./check-run";
import { CAUSE_BASELINE, CAUSE_INFRA } from "./check-verdict";
import { classify, type FailureFacts, redElsewhere } from "./failure-class";
import { redIds, redTestsOf } from "./fingerprint";
import { fileFollowUp } from "./follow-up";
import { causelessGateOf, type Gate } from "./gate";
import { readMainLine } from "./git";
import {
  applyRulings,
  carry,
  closureCards,
  criteriaOf,
  type GradedLine,
  gradeFailureText,
  gradeLines,
  lastGradeOf,
  obligationRecord,
} from "./grade";
import { diffOf, gradeCandidate } from "./grader";
import { gateHeldOut, heldOutFailureText } from "./held-out-gate";
import { runHeldOut } from "./held-out-run";
import { openPipelineLog } from "./log";
import { portEnv, treePorts } from "./ports";
import { blockingFindings, type Finding, REVIEW_LIMIT, reviewFailureText } from "./review";
import { reviewCandidate } from "./reviewer";
import { CARD_LINE, cardOfLine, failsOnlySmall, usesUpCap } from "./small-gap";
import { takeStamp } from "./stamp";
import { authorSteps, freshenSteps, readSteps, writeSteps } from "./step-author";
import type { Step } from "./steps";
import { mergeTip } from "./tip-in";
import { commitPass, openWorktree, removeWorktree, treeOf } from "./worktree";

export type BuildRequest = {
  ticketId: string;
  target: string;
  /** The retry cap: the number of red passes that ends the build. */
  cap: number;
  map: MapStore;
  ticketText: string;
  specText: string;
  /** The id of a build that died: this run continues it under the same id. See #build-died. */
  resume?: string;
};

/** The last failure of the first pass after a death. The brief carries it. See #build-died. */
export const DIED_FAILURE = failureText(
  "the process of the earlier build died before its pass ended",
  "Work the dead pass did not commit is lost. The branch holds the last commit of the ticket.",
);

export type BuildOutcome = {
  result: "green" | "capped" | "broken" | "archived" | "question";
  reason: string;
  branch?: string;
  passes: number;
};

/** How often the builder loop reads the board for an archive of its ticket. See #build-archive-ends. */
function archivePollMs(): number {
  const set = Number(process.env.WERK_ARCHIVE_POLL_MS);
  return Number.isFinite(set) && set > 0 ? set : 1000;
}

/** The words of the reason a build ends, from what the standing says. */
function stopReason(
  stop: "retry cap" | "free-pass ceiling" | "no progress",
  cap: number,
  passes: number,
  facts: { red: string[]; judge?: boolean },
  failureClass: string,
): string {
  const red = facts.red.join(", ");
  if (stop === "retry cap") {
    return `${facts.judge ? "the grader or the review still fails" : "the checks are still red"} (${red}); the retry cap (${cap}) is reached`;
  }
  if (stop === "free-pass ceiling") {
    return `free-pass ceiling: ${FREE_PASS_LIMIT} red passes in a row blamed nothing in the code; the last was ${failureClass} (${red})`;
  }
  return `no progress: pass ${passes} repeats the code and the failure of two earlier passes (${red})`;
}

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

  // A ticket that the merge queue sent back builds on its own branch. See #build-conflict.
  const sentBack = board.read().board.tickets.get(ticketId)?.reason ?? "";
  const afterMerge = sentBack.startsWith(CONFLICT_PREFIX) || sentBack.startsWith(MOVED_PREFIX);
  const opened = await openWorktree(request.target, ticketId, afterMerge);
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
  let failure: string | undefined = request.resume === undefined ? undefined : DIED_FAILURE;
  let passes =
    request.resume === undefined ? 0 : (board.read().board.builds?.[buildId]?.passes ?? 0);
  // True when the last counted failure repeated an earlier one; the next brief says so.
  let repeats = false;
  let agentFactsOfPass: { silent?: boolean; looping?: boolean } = {};
  // The causes the builder named in the pass that just ended. See #build-dispute.
  let named: BoardCause[] = [];
  // True when the last pass named a spec gap: the next pass is a decision pass.
  let specGapNamed = false;
  const ticketPassLog = () => {
    const folded = board.read().board;
    return ticketPasses(folded.passLog ?? [], ticketId, folded.tickets.get(ticketId)?.capResetAt);
  };
  repeats = standing(ticketPassLog().records, buildId, request.cap).repeat;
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
  /**
   * Records a red pass with its class and fingerprint, then reads where the ticket stands across every
   * build. Returns the outcome when the pass ends the build. See #build-failure-record.
   */
  const redPass = async (
    commit: string,
    facts: Omit<FailureFacts, "elsewhere"> & { red: string[] },
    gate: Gate,
    extra: Record<string, unknown>,
  ): Promise<BuildOutcome | undefined> => {
    const at = new Date();
    const folded = board.read().board;
    const elsewhere = redElsewhere(
      (folded.passLog ?? [])
        .filter((p) => p.result === "red")
        .map((p) => ({ ticket: p.ticket, red: p.fingerprint?.red, at: p.at })),
      { ticket: ticketId, red: facts.red, now: at },
    );
    const { class: failureClass } = classify({ ...facts, elsewhere, ...agentFactsOfPass });
    const hint = named.map((c) => c.cause).join(", ");
    board.write([
      {
        type: "pass_recorded",
        build: buildId,
        pass: passes,
        result: "red",
        // A silent, looping or dead pass judged nothing, so its gate has no cause. See #ms-fail.
        gate: causelessGateOf(failureClass) ?? gate,
        ...extra,
        ...(hint === "" ? {} : { hint }),
        class: failureClass,
        fingerprint: { tree: (await treeOf(worktree)) ?? commit, red: facts.red },
        commit,
        at: at.toISOString(),
      },
    ]);
    const { records, resetAfter } = ticketPassLog();
    const where = standing(records, buildId, request.cap, resetAfter);
    repeats = where.repeat;
    if (where.stop === undefined) return undefined;
    return {
      result: "capped",
      reason: stopReason(where.stop, request.cap, passes, facts, failureClass),
      branch: worktree.branch,
      passes,
    };
  };
  /**
   * Reads the ticket's total across its builds against the money lines. The first crossing of the flag
   * line writes an over-budget event; the stop line ends the build. See #build-budget-money.
   */
  const money = (): BuildOutcome | undefined => {
    const folded = board.read().board;
    const builds = folded.builds ?? {};
    const totals = ticketTotals(pipeline.read().steps, builds);
    const green = new Set(
      Object.values(builds)
        .filter((b) => b.ended === "green")
        .map((b) => b.ticket),
    );
    const lines = budgetLines(
      [...green].map((id) => totals.get(id) ?? 0),
      budgetSettings(process.env),
    );
    const total = totals.get(ticketId) ?? 0;
    const where = standingOfCost(total, lines);
    if (where === "within") return undefined;
    if (folded.tickets.get(ticketId)?.overBudget === undefined) {
      board.write([
        {
          type: "ticket_over_budget",
          id: ticketId,
          build: buildId,
          spent: total,
          line: lines.flag,
        },
      ]);
    }
    if (where === "flag") return undefined;
    return {
      result: "capped",
      reason: `money ceiling: the ticket's builds cost $${total.toFixed(2)}, over the stop line of $${lines.stop.toFixed(2)}`,
      branch: worktree.branch,
      passes,
    };
  };
  /** The gate of a pass that the grader, the review or a held-out step failed, in that order. */
  const failedGate = (line: GradedLine | undefined, finding: Finding | undefined): Gate => {
    if (line)
      return { kind: "grader", card: line.id.startsWith(CARD_LINE) ? cardOfLine(line) : line.id };
    if (finding) return { kind: "review", area: finding.area, severity: finding.severity };
    return { kind: "check", name: "held-out" };
  };
  /** Keeps a question no option could answer on the board and ends the build on it. See #build-arbiter. */
  const keepQuestion = (gap: GapDecision, why: string): BuildOutcome => {
    board.write([
      {
        type: "question_kept",
        id: ticketId,
        build: buildId,
        question: gap.question,
        options: gap.options.map(({ label, why: reason }) => ({
          label,
          ...(reason ? { why: reason } : {}),
        })),
        reason: why,
      },
    ]);
    return {
      result: "question",
      reason: `no option can be ranked: ${gap.question} (${why})`,
      branch: worktree.branch,
      passes,
    };
  };
  /**
   * Runs the ticket's own held-out steps on a candidate that passed its checks, grade and review, and
   * records the run. Returns the steps that fail the pass, as step text. See #val-heldout-own.
   */
  const heldOutOf = async (candidate: string): Promise<Step[]> => {
    try {
      await authoring;
      const fresh = await freshenSteps({
        mapDir: map.dir,
        ticketId,
        card: (id) => citedCards(map.read().map, request.ticketText).find((c) => c.id === id),
        run: buildId,
      });
      const steps = (fresh?.steps ?? []).filter((step) => step.left === undefined);
      if (steps.length === 0) return [];
      const main = await readMainLine({ cwd: request.target });
      const result = await runHeldOut({
        target: request.target,
        commit: candidate,
        ticketId,
        steps,
        mapDir: map.dir,
        run: buildId,
        pass: passes,
        ...(main.kind === "found" ? { baseCommit: main.sha } : {}),
      });
      const redBefore = (board.read().board.heldOut ?? [])
        .filter((h) => h.build === buildId && h.pass === passes - 1)
        .flatMap((h) => h.steps.filter((s) => s.result === "red").map((s) => s.step));
      const verdict = gateHeldOut({ steps, ends: result.steps, redBefore });
      board.write([
        {
          type: "held_out_result",
          id: ticketId,
          build: buildId,
          pass: passes,
          steps: result.steps.map(({ step, result: state, reason, left }) => ({
            step,
            result: state,
            ...(reason === undefined ? {} : { reason }),
            ...(left === undefined ? {} : { left }),
          })),
          at: new Date().toISOString(),
        },
      ]);
      const leaving = new Map(verdict.leaving.map((l) => [l.step, l.reason]));
      const stored = readSteps(map.dir, ticketId);
      if (stored && leaving.size > 0) {
        writeSteps(map.dir, {
          ...stored,
          steps: stored.steps.map((step) =>
            leaving.has(step.id) ? { ...step, left: leaving.get(step.id) as string } : step,
          ),
        });
      }
      return verdict.failing;
    } catch (error) {
      console.error(`held-out steps of ${ticketId} did not run: ${(error as Error).message}`);
      return [];
    }
  };
  try {
    if (afterMerge && request.resume === undefined) {
      // The tip goes into the branch now, so the first brief holds the conflicted files and the output.
      const tip = await mergeTip(worktree);
      if (tip.kind === "broken") {
        return { result: "broken", reason: tip.reason, branch: worktree.branch, passes: 0 };
      }
      failure = failureText(
        "the merge queue sent the ticket back",
        tip.kind === "conflict" ? tip.output : sentBack,
      );
    }
    for (;;) {
      // The cost of the pass that just ended is in the pipeline log by now.
      if (passes > 0 || request.resume !== undefined) {
        const over = money();
        if (over) return over;
      }
      passes += 1;
      if (archived || isArchived()) return stopped();
      const folded = map.read().map;
      const ofBuild = ticketPassLog().records.filter((r) => r.build === buildId);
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
        repeats,
        decisionPass:
          specGapNamed ||
          sameAreaTwice(ofBuild.map((r) => ({ result: r.result, red: r.fingerprint?.red }))),
      });
      const causesBefore = board.read().board.causes?.length ?? 0;
      const session = await runAgent({
        role: "builder",
        cwd: worktree.path,
        prompt,
        run: buildId,
        pass: passes,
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
      named = (board.read().board.causes ?? [])
        .slice(causesBefore)
        .filter((c) => c.ticket === ticketId && c.build === buildId);
      specGapNamed = named.some((c) => c.cause === "spec gap");
      agentFactsOfPass = {
        silent: session.cancelled === "silence" || session.cancelled === "frozen",
        looping: session.cancelled === "loop",
      };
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
        failure = failureText("the merge of the main line's tip conflicted", tip.output);
        const ended = await redPass(
          commit.commit,
          { conflict: true, red: redIds({ checks: ["merge"] }), output: tip.output },
          { kind: "merge" },
          {},
        );
        if (ended) return ended;
        continue;
      }

      // The loop's own run of the checks is the verdict, whatever the agent claims.
      let red: { target: string; output: string; infra: boolean; baseRed?: string[] } | undefined;
      const masked: string[] = [];
      for (const target of checks) {
        const outcome = await runCheck({ target, tree: worktree.path, ports });
        const ids = { run: buildId, stepId: `${buildId}-p${passes}-${target}`, pass: passes };
        if (archived || isArchived()) {
          recordCheck(pipeline, ids, outcome);
          return stopped(commit.commit);
        }
        if (outcome.result !== "red") recordCheck(pipeline, ids, outcome);
        if (outcome.result === "red") {
          const infra = outcome.cause === CAUSE_INFRA;
          // A red that stays red is read against the same check on the base commit.
          if (!infra && notComparable(outcome.output) === undefined) {
            const base = await baseResult({
              target: request.target,
              check: target,
              log: pipeline,
            }).catch(() => undefined);
            if (archived || isArchived()) {
              recordCheck(pipeline, ids, outcome);
              return stopped(commit.commit);
            }
            if (base) {
              const compared = compareToBase(outcome.output, base);
              if (compared.kind === "masked") {
                // The check counts as green against the baseline, and the log says so.
                recordCheck(pipeline, ids, { ...outcome, result: "green", cause: CAUSE_BASELINE });
                masked.push(...compared.tests);
                continue;
              }
              recordCheck(pipeline, ids, outcome);
              red = { target, output: outcome.output, infra, baseRed: compared.baseRed };
              break;
            }
          }
          recordCheck(pipeline, ids, outcome);
          red = { target, output: outcome.output, infra };
          break;
        }
      }
      if (archived || isArchived()) return stopped(commit.commit);
      if (red) {
        failure = failureText(`make ${red.target} failed`, red.output);
        const ended = await redPass(
          commit.commit,
          {
            infra: red.infra,
            output: red.output,
            red: redIds({ checks: [red.target], tests: redTestsOf(red.output) }),
            ...(red.baseRed ? { baseRed: redIds({ tests: red.baseRed }) } : {}),
            masked: masked.length > 0,
          },
          { kind: "check", name: red.target },
          masked.length > 0 ? { masked } : {},
        );
        if (ended) return ended;
      } else {
        // The checks are green, so a read-only grader scores the diff. See #pipe-grader.
        const folded = map.read().map;
        const closure = closureCards(folded, cited);
        const rulingsOfTicket = () =>
          (board.read().board.rulings ?? []).filter((r) => r.ticket === ticketId);
        const graded = await gradeCandidate({
          worktree,
          mapDir: map.dir,
          run: buildId,
          pass: passes,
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
          rulings: rulingsOfTicket(),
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
          failure = failureText("the grader gave no readable answer", graded.reason);
          const ended = await redPass(
            commit.commit,
            { judgeDefect: true, red: redIds({ checks: ["grader"] }) },
            { kind: "broken" },
            { cause: "judge-defect" },
          );
          if (ended) return ended;
          continue;
        }
        // A waived line fails no more; a line the builder disputed and the grader holds again goes to the arbiter.
        let grade = applyRulings(graded.grade, rulingsOfTicket(), ticketId);
        const arbiterAsk = {
          worktree,
          mapDir: map.dir,
          run: buildId,
          baseEnv: { ...process.env, ...portEnv(ports), WERK_BUILD: buildId },
          onStart(agent: { stop: () => void }) {
            live = agent;
            if (archived) agent.stop();
          },
        };
        const decisionsNow = () => board.read().board.decisions ?? [];
        const disputes = disputedLines({
          named,
          failedNow: grade.lines.filter((l) => !l.pass),
          failedBefore: earlier.filter((l) => !l.pass).map((l) => l.id),
          ruled: rulingsOfTicket().map((r) => r.line),
        });
        for (const { line, cause } of disputes) {
          const answer = await ruleDispute(
            arbiterAsk,
            disputePrompt({
              ticketText: request.ticketText,
              closure,
              decisions: decisionsNow(),
              line,
              cause,
              diff: (await diffOf(worktree)) ?? "",
            }),
          );
          live = undefined;
          if (archived || isArchived()) return stopped(commit.commit);
          board.write([
            {
              type: "ruling_recorded",
              id: ticketId,
              build: buildId,
              line: line.id,
              ruling: answer?.ruling ?? "uphold",
              reason: answer?.reason ?? "the arbiter gave no ruling, so the finding stays",
            },
          ]);
        }
        if (disputes.length > 0) grade = applyRulings(grade, rulingsOfTicket(), ticketId);
        const failed = grade.lines.filter((line) => !line.pass);
        const gaps = failed.flatMap((line) =>
          line.decision ? [{ line, gap: line.decision }] : [],
        );
        // The pass that would use up the cap counts as green when it fails only on small gaps.
        // See #build-grade-defer.
        const deferred =
          failsOnlySmall(grade.lines) &&
          usesUpCap(ticketPassLog().records, ticketPassLog().resetAfter, request.cap);
        const standingFailed = deferred ? [] : failed;
        // One reviewer reads a candidate whose checks and grade are green, at most twice per build.
        let review: Finding[] | undefined;
        if (standingFailed.length === 0 && reviews < REVIEW_LIMIT) {
          reviews += 1;
          review = await reviewCandidate({
            worktree,
            mapDir: map.dir,
            run: buildId,
            pass: passes,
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
        // The ticket's own held-out steps run on a candidate that passed everything else.
        const heldFailing =
          standingFailed.length === 0 && blocking.length === 0
            ? await heldOutOf(commit.commit)
            : [];
        if (archived || isArchived()) return stopped(commit.commit);
        const record = {
          ...(masked.length > 0 ? { masked } : {}),
          ...(standingFailed.length > 0
            ? { cause: "judge" }
            : blocking.length > 0
              ? { cause: "review" }
              : heldFailing.length > 0
                ? { cause: "held-out" }
                : {}),
          grade,
          ...(review ? { review: { findings: review } } : {}),
        };
        earlier = carry(earlier, grade);
        if (standingFailed.length === 0 && blocking.length === 0 && heldFailing.length === 0) {
          // A green pass is not stopped for its cost, but a crossing of the flag line is still recorded.
          money();
          board.write([
            {
              type: "pass_recorded",
              build: buildId,
              pass: passes,
              result: "green",
              ...record,
              commit: commit.commit,
              at,
            },
          ]);
          if (deferred) {
            const filed = await fileFollowUp({
              mapDir: map.dir,
              source: ticketId,
              gaps: failed.map((l) => ({ card: cardOfLine(l), score: l.score, gap: l.gap })),
            });
            if (!filed.filed) console.error(`no follow-up for ${ticketId}: ${filed.reason}`);
          }
          return {
            result: "green",
            reason: "the checks and the grader are green",
            branch: worktree.branch,
            passes,
          };
        }
        failure =
          blocking.length > 0
            ? reviewFailureText(review ?? [])
            : heldFailing.length > 0
              ? heldOutFailureText(heldFailing)
              : gradeFailureText(grade, rulingsOfTicket());
        const ended = await redPass(
          commit.commit,
          {
            judge: true,
            personGap: gaps.length > 0,
            masked: masked.length > 0,
            red: redIds({
              checks: heldFailing.map((step) => `held-out:${step.id}`),
              gradeLines: failed.map((l) => l.id),
              findings: blocking.map((f) => `${f.area}:${f.file}`),
            }),
          },
          failedGate(failed[0], blocking[0]),
          record,
        );
        if (ended) return ended;
        // An arbiter answers each gap before the next pass; its pass costs the ticket nothing.
        const answered: string[] = [];
        const cards = [...new Set([...cited, ...closure.map((c) => c.id)])];
        for (const { line, gap } of gaps) {
          const answer = await answerGap(
            arbiterAsk,
            gapPrompt({
              ticketText: request.ticketText,
              closure,
              decisions: decisionsNow(),
              gap,
              line,
            }),
            gap,
            cards,
          );
          live = undefined;
          if (archived || isArchived()) return stopped(commit.commit);
          if (answer.kind === "blocked") return keepQuestion(gap, answer.reason);
          board.write([
            {
              type: "decision_recorded",
              id: ticketId,
              build: buildId,
              question: gap.question,
              options: gap.options.map(({ label, why }) => ({ label, ...(why ? { why } : {}) })),
              chosen: answer.chosen,
              rule: answer.rule,
              why: answer.why,
              review: answer.review,
              refines: answer.refines || "build-arbiter",
              basis: answer.basis,
              actor: "arbiter",
            },
          ]);
          answered.push(`- ${decisionsNow().at(-1)?.id}: ${answer.rule} (line ${line.id})`);
        }
        if (answered.length > 0) {
          failure = `${failure}\n\nThe arbiter answered each question that needs a decision. Build on these decisions:\n${answered.join("\n")}`;
        }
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
  const folded = board.read().board;
  if (request.resume !== undefined) {
    const dead = folded.builds?.[request.resume];
    if (dead?.ended !== "died" || dead.ticket !== ticketId) {
      throw new Error(`build ${request.resume} is not a dead build of ${ticketId}`);
    }
  }
  const build = request.resume ?? newBuildId(ticketId, now());
  const obligation = `build-${build}`;
  const at = () => now().toISOString();

  const stamp = takeStamp(map.dir);
  board.write([
    {
      type: "build_started",
      build,
      id: ticketId,
      pid: process.pid,
      cap:
        request.resume === undefined ? request.cap : (folded.builds?.[build]?.cap ?? request.cap),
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
    // A continued build keeps the obligation that its first process opened.
    if (request.resume === undefined) {
      map.write([{ type: "obligation_opened", id: obligation, build, ticket: ticketId, cards }]);
    }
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
