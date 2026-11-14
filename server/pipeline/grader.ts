// Runs the grader of a green pass: one read-only session over the diff, and one more for the lines it
// left out. See #pipe-grader, #build-judge-reask and #pipe-judge-read-only.
import { type RunRequest, replyText, runAgent } from "../agent/runner";
import type { BoardDecision, BoardRuling } from "../board/fold";
import type { BriefCard } from "./brief";
import { readMainLine, runGit } from "./git";
import {
  type Grade,
  type GradedLine,
  type GradeLine,
  gradePrompt,
  missingIds,
  parseReply,
  settle,
  type Verdict,
} from "./grade";
import type { Worktree } from "./worktree";

export type GradeRequest = {
  worktree: Worktree;
  mapDir: string;
  /** The build id, which every pipeline step of the build shares. */
  run: string;
  /** The builder pass the grader judges. */
  pass?: number;
  ticketText: string;
  storyLines: string[];
  criteria: string[];
  closure: BriefCard[];
  decisions: BoardDecision[];
  /** The obligation record as text. */
  obligation: string;
  wantsAdvice: boolean;
  lines: GradeLine[];
  /** The arbiter's rulings on this ticket's lines. */
  rulings?: BoardRuling[];
  /** The grade before this one, as each line stands. */
  earlier: GradedLine[];
  baseEnv?: RunRequest["baseEnv"];
  /** Gets the live session so an archive can stop it. */
  onStart?: (agent: { stop: () => void }) => void;
};

export type GradeOutcome = { kind: "graded"; grade: Grade } | { kind: "defect"; reason: string };

/** The reply of one grader session, or undefined when it gave none. */
async function ask(request: GradeRequest, prompt: string): Promise<string | undefined> {
  let reply: string | undefined;
  try {
    await runAgent({
      role: "grader",
      cwd: request.worktree.path,
      prompt,
      run: request.run,
      ...(request.pass === undefined ? {} : { pass: request.pass }),
      mapDir: request.mapDir,
      ...(request.baseEnv ? { baseEnv: request.baseEnv } : {}),
      onLine: (line) => {
        reply = replyText(line) ?? reply;
      },
      ...(request.onStart ? { onStart: (agent) => request.onStart?.(agent) } : {}),
    });
  } catch {
    return undefined;
  }
  return reply;
}

/** The diff of the branch against the main line's tip, which the pass has merged in. */
export async function diffOf(worktree: Worktree): Promise<string | undefined> {
  const main = await readMainLine({ cwd: worktree.target });
  if (main.kind !== "found") return undefined;
  const diff = await runGit(["diff", main.sha, "HEAD"], { cwd: worktree.path });
  return diff.ok ? diff.stdout : undefined;
}

/**
 * Grades the pass. The first answer must hold one readable verdict at least, or the grader has a
 * defect. The lines it left out are asked once more, those lines only; a line still without a verdict
 * is left out of the grade and listed as missing.
 */
export async function gradeCandidate(request: GradeRequest): Promise<GradeOutcome> {
  const diff = await diffOf(request.worktree);
  if (diff === undefined)
    return { kind: "defect", reason: "the diff against the tip could not be read" };
  const wanted = request.lines.map((l) => l.id);
  const promptFor = (lines: GradeLine[]) =>
    gradePrompt({ ...request, diff, lines, obligation: request.obligation });

  const first = parseReply(await ask(request, promptFor(request.lines)), wanted);
  if (first === undefined || first.verdicts.length === 0) {
    return { kind: "defect", reason: "the grader's answer holds no readable verdict" };
  }
  const verdicts: Verdict[] = [...first.verdicts];
  const advice = [...first.advice];
  const left = missingIds(request.lines, verdicts);
  if (left.length > 0) {
    const again = request.lines.filter((l) => left.includes(l.id));
    const second = parseReply(await ask(request, promptFor(again)), left);
    if (second) {
      verdicts.push(...second.verdicts);
      advice.push(...second.advice);
    }
  }
  return {
    kind: "graded",
    grade: {
      lines: settle(request.lines, verdicts, request.earlier),
      missing: missingIds(request.lines, verdicts),
      advice: request.wantsAdvice ? advice : [],
    },
  };
}
