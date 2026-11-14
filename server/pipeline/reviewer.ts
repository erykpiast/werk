// Runs the reviewer of a green pass: one read-only session with a fresh context that reads the diff
// once. See #pipe-review, #pipe-review-one-session and #pipe-judge-read-only.
import { type RunRequest, replyText, runAgent } from "../agent/runner";
import { diffOf } from "./grader";
import { type Finding, parseReview, reviewPrompt } from "./review";
import type { Worktree } from "./worktree";

export type ReviewRequest = {
  worktree: Worktree;
  mapDir: string;
  /** The build id, which every pipeline step of the build shares. */
  run: string;
  /** The builder pass the reviewer reads. */
  pass?: number;
  ticketText: string;
  baseEnv?: RunRequest["baseEnv"];
  /** Gets the live session so an archive can stop it. */
  onStart?: (agent: { stop: () => void }) => void;
};

/**
 * Reviews the pass. A session that gives no readable answer, or none at all, reports no finding: the
 * review blocks only on a finding it reports.
 */
export async function reviewCandidate(request: ReviewRequest): Promise<Finding[]> {
  const diff = await diffOf(request.worktree);
  if (diff === undefined) return [];
  let reply: string | undefined;
  try {
    await runAgent({
      role: "reviewer",
      cwd: request.worktree.path,
      prompt: reviewPrompt({ diff, ticketText: request.ticketText }),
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
    return [];
  }
  return parseReview(reply);
}
