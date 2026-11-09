// The one runner that every pipeline module uses for git. See #build-git-transient and
// #build-watchdog.
import { classifyFailure, type RetrySettings, retrySettings } from "./git-failure";

export type GitRun = { code: number; stdout: string; stderr: string; startError?: string };
export type GitExec = (args: string[], cwd: string) => Promise<GitRun>;

export type GitResult =
  | { ok: true; stdout: string; tries: number }
  | {
      /** `git-failure`: a resource or lock failure that outlasted the retries. */
      ok: false;
      reason: "git-failure" | "failed";
      code: number;
      stderr: string;
      tries: number;
    };

export type GitOptions = {
  cwd: string;
  exec?: GitExec;
  settings?: RetrySettings;
};

/** Runs git once. A process that cannot start comes back with its error code in `startError`. */
export const spawnGit: GitExec = async (args, cwd) => {
  try {
    const proc = Bun.spawn(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
    const [stdout, stderr, code] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    return { code, stdout, stderr };
  } catch (error) {
    const code = (error as { code?: string }).code ?? "UNKNOWN";
    return { code: -1, stdout: "", stderr: String(error), startError: code };
  }
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function runGit(args: string[], options: GitOptions): Promise<GitResult> {
  const exec = options.exec ?? spawnGit;
  const { retries, pauseMs } = options.settings ?? retrySettings(process.env);
  let tries = 0;
  for (;;) {
    tries += 1;
    const run = await exec(args, options.cwd);
    if (run.code === 0) return { ok: true, stdout: run.stdout, tries };
    const kind = classifyFailure({ code: run.startError, stderr: run.stderr });
    if (kind === "other") {
      return { ok: false, reason: "failed", code: run.code, stderr: run.stderr, tries };
    }
    if (tries > retries) {
      return { ok: false, reason: "git-failure", code: run.code, stderr: run.stderr, tries };
    }
    await sleep(pauseMs);
  }
}

let worktreeQueue: Promise<unknown> = Promise.resolve();

/** A worktree change runs alone: one at a time inside this process, in the order asked. */
export function runWorktreeChange(args: string[], options: GitOptions): Promise<GitResult> {
  const next = worktreeQueue.then(() => runGit(args, options));
  worktreeQueue = next.catch(() => undefined);
  return next;
}

export type MainLine =
  | { kind: "found"; branch: "main" | "master"; sha: string; tries: number }
  | { kind: "missing-branch" }
  | { kind: "git-failure"; stderr: string; tries: number };

/**
 * Reads the main line. A read that fails for any reason other than an absent branch is a git
 * failure, never a missing branch, so a caller can tell a busy machine from a repository with no
 * main line.
 */
export async function readMainLine(options: GitOptions): Promise<MainLine> {
  for (const branch of ["main", "master"] as const) {
    const result = await runGit(
      ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`],
      options,
    );
    if (result.ok) return { kind: "found", branch, sha: result.stdout.trim(), tries: result.tries };
    // With --quiet, an absent branch is exit 1 and no message.
    if (result.reason === "failed" && result.code === 1 && result.stderr.trim() === "") continue;
    return { kind: "git-failure", stderr: result.stderr, tries: result.tries };
  }
  return { kind: "missing-branch" };
}
