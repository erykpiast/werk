// The merge of one green ticket onto the main line. See #build-merge, #build-merge-red and
// #build-conflict. The ticket's branch is merged with the main line's tip in a temporary worktree,
// each check runs there once, and the main line moves only from the value it had at the start.
import { mergeConflictedFile } from "./add-only-file";
import { runCheck } from "./check-run";
import { type GitResult, readMainLine, runGit } from "./git";
import { treePorts } from "./ports";
import { IDENTITY, openDetachedWorktree, removeWorktree } from "./worktree";

export type MergeOutcome =
  | { kind: "merged"; commit: string; base: string; red: string[]; reds: RedCheck[] }
  /** git could not merge the branch with the tip: the ticket goes back to the builder. */
  | { kind: "conflict"; output: string }
  /** The main line moved while the merge ran, and was not overwritten: the ticket goes back too. */
  | { kind: "moved"; base: string }
  /** The checkout of the main line has local changes that block the fast-forward. Nothing moved. */
  | { kind: "blocked"; reason: string }
  /** `missing`: the target has no main line, so nothing can build or merge. */
  | { kind: "broken"; reason: string; missing?: true };

/** A check that was red on the merged tree, with its output for the follow-up ticket. */
export type RedCheck = { check: string; output: string };

export type MergeRequest = {
  target: string;
  branch: string;
  /** The ticket's make targets; each runs once on the merged tree. */
  checks: string[];
};

const failed = (what: string, result: Extract<GitResult, { ok: false }>): string =>
  `${what}: ${result.stderr.trim() || `git exited ${result.code}`}`;

export async function mergeTicket(request: MergeRequest): Promise<MergeOutcome> {
  const { target, branch, checks } = request;
  const at = { cwd: target };
  const main = await readMainLine(at);
  if (main.kind !== "found") {
    return {
      kind: "broken",
      reason:
        main.kind === "git-failure"
          ? `git failed on the target: ${main.stderr.trim()}`
          : `the target ${target} has no main line`,
      ...(main.kind === "missing-branch" ? { missing: true as const } : {}),
    };
  }
  const base = main.sha;
  const exists = await runGit(["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`], at);
  if (!exists.ok) return { kind: "broken", reason: `the branch ${branch} does not exist` };

  const opened = await openDetachedWorktree(target, base);
  if (!opened.ok) return { kind: "broken", reason: opened.reason };
  const { worktree } = opened;
  const inside = { cwd: worktree.path };
  try {
    const merge = await runGit(
      [...IDENTITY, "merge", "--no-edit", "--no-verify", "-m", `werk: merge ${branch}`, branch],
      inside,
    );
    if (!merge.ok) {
      const listed = await runGit(["diff", "--name-only", "--diff-filter=U"], inside);
      const files = listed.ok ? listed.stdout.split("\n").filter((line) => line !== "") : [];
      if (files.length === 0) return { kind: "broken", reason: failed("git merge failed", merge) };
      // A file where each side only added lines keeps both sides' lines. See #build-conflict-add-only.
      const open: string[] = [];
      for (const file of files) {
        if (!(await mergeConflictedFile(worktree.path, file))) open.push(file);
      }
      if (open.length > 0) {
        return {
          kind: "conflict",
          output: [
            `git could not merge ${branch} with the main line's tip ${base}.`,
            ...open.map((file) => `- ${file}`),
          ].join("\n"),
        };
      }
      const done = await runGit([...IDENTITY, "commit", "--no-edit", "--no-verify"], inside);
      if (!done.ok) return { kind: "broken", reason: failed("git commit failed", done) };
    }
    const head = await runGit(["rev-parse", "HEAD"], inside);
    if (!head.ok) return { kind: "broken", reason: failed("git rev-parse failed", head) };
    const commit = head.stdout.trim();

    // Each check runs once, whatever its result: a red check does not stop the merge.
    const ports = treePorts.allocate(worktree.path);
    const reds: RedCheck[] = [];
    try {
      for (const check of checks) {
        const outcome = await runCheck({ target: check, tree: worktree.path, ports });
        if (outcome.result === "red") reds.push({ check, output: outcome.output });
      }
    } finally {
      treePorts.release(worktree.path);
    }

    const moved = await moveMainLine(target, main.branch, base, commit);
    if (moved.kind === "ok")
      return { kind: "merged", commit, base, red: reds.map((r) => r.check), reds };
    return moved;
  } finally {
    await removeWorktree(worktree);
  }
}

/** True when the main line still holds `base`; false when it moved. Undefined when git cannot say. */
async function unmoved(target: string, base: string): Promise<boolean | undefined> {
  const now = await readMainLine({ cwd: target });
  return now.kind === "found" ? now.sha === base : undefined;
}

type Moved = { kind: "ok" } | Exclude<MergeOutcome, { kind: "merged" | "conflict" }>;

/**
 * Moves the main line from `base` to `commit` and nothing else. A checkout of the main line follows
 * by fast-forward, which git refuses when local changes would be lost; then nothing has moved.
 */
async function moveMainLine(
  target: string,
  branch: string,
  base: string,
  commit: string,
): Promise<Moved> {
  const at = { cwd: target };
  const current = await runGit(["symbolic-ref", "--quiet", "--short", "HEAD"], at);
  const checkedOut = current.ok && current.stdout.trim() === branch;
  const result = checkedOut
    ? await runGit(["merge", "--ff-only", "--no-verify", commit], at)
    : await runGit(["update-ref", `refs/heads/${branch}`, commit, base], at);
  if (result.ok) return { kind: "ok" };
  const still = await unmoved(target, base);
  if (still === false) {
    const now = await readMainLine(at);
    return { kind: "moved", base: now.kind === "found" ? now.sha : base };
  }
  if (still === undefined)
    return { kind: "broken", reason: failed("git failed on the target", result) };
  if (checkedOut) {
    return {
      kind: "blocked",
      reason: `the checkout of ${branch} cannot fast-forward: ${result.stderr.trim()}`,
    };
  }
  return { kind: "broken", reason: failed(`git could not move ${branch}`, result) };
}
