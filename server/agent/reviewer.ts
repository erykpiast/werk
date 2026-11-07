// Starts a reviewer for the cards an amend marked, as a detached one-shot process that the caller
// does not wait for. See #map-review-start, #map-review and #map-review-asks.
import { join } from "node:path";
import type { FoldedMap } from "./build-rule-titles";
import { buildLaunchConfig } from "./launch-config";
import { REVIEWER_ROLE, reviewerArgs, reviewerPrompt } from "./reviewer-job";

/** The file beside the map's log that holds what each reviewer did. The map folder ignores it. */
export const REVIEW_OUTPUT = "reviews.log";

const runner = join(import.meta.dirname, "review-run.ts");

/**
 * Starts the reviewer and returns at once. The project folder is the start folder of the agent,
 * and the map folder holds the output file.
 */
export function startReviewer(options: {
  mapDir: string;
  projectDir: string;
  changed: string;
  marked: string[];
  /** The folded map, for the build-rule titles. */
  map?: FoldedMap;
  baseEnv?: Record<string, string | undefined>;
}): void {
  const config = buildLaunchConfig({
    role: REVIEWER_ROLE,
    projectDir: options.projectDir,
    map: options.map,
    baseEnv: options.baseEnv,
  });
  const job = {
    args: reviewerArgs(config.args),
    cwd: options.projectDir,
    prompt: reviewerPrompt(options.changed, options.marked),
    output: join(options.mapDir, REVIEW_OUTPUT),
  };
  const proc = Bun.spawn([process.execPath, runner, JSON.stringify(job)], {
    cwd: options.projectDir,
    env: config.env,
    stdin: "ignore",
    stdout: "ignore",
    stderr: "ignore",
    detached: true,
  });
  proc.unref();
}
