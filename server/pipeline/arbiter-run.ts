// Runs the arbiter: one read-only session per answer. See #build-arbiter, #build-dispute and
// #pipe-judge-read-only. The arbiter's pass is no builder pass, so it never raises the retry cap.
import { type RunRequest, replyText, runAgent } from "../agent/runner";
import type { GapDecision } from "../board/fold";
import {
  type ArbiterCause,
  type DisputeAnswer,
  firstOptionStands,
  type GapAnswer,
  parseDisputeAnswer,
  parseGapAnswer,
} from "./arbiter";
import type { Worktree } from "./worktree";

export type ArbiterRequest = {
  worktree: Worktree;
  mapDir: string;
  /** The build id, which every pipeline step of the build shares. */
  run: string;
  baseEnv?: RunRequest["baseEnv"];
  /** Gets the live session so an archive can stop it. */
  onStart?: (agent: { stop: () => void }) => void;
};

/** The reply of one arbiter session, or undefined when it gave none. */
async function ask(
  request: ArbiterRequest,
  cause: ArbiterCause,
  prompt: string,
): Promise<string | undefined> {
  let reply: string | undefined;
  try {
    await runAgent({
      role: "arbiter",
      cause,
      cwd: request.worktree.path,
      prompt,
      run: request.run,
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

/**
 * Answers one gap. A session with no readable answer is asked once more; when the second gives none
 * either, the first option named stands.
 */
export async function answerGap(
  request: ArbiterRequest,
  prompt: string,
  gap: GapDecision,
  cards: string[],
): Promise<GapAnswer> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const answer = parseGapAnswer(await ask(request, "gap", prompt), gap, cards);
    if (answer) return answer;
  }
  return firstOptionStands(gap, cards);
}

/** Rules on one disputed finding, or undefined when the arbiter gave no ruling. */
export async function ruleDispute(
  request: ArbiterRequest,
  prompt: string,
): Promise<DisputeAnswer | undefined> {
  return parseDisputeAnswer(await ask(request, "dispute", prompt));
}
