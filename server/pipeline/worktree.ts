// The worktree and the branch of one ticket's build in the target repository.
// See #build-ticket and #build-stateless. Every git call goes through the git runner.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type GitResult, readMainLine, runGit, runWorktreeChange } from "./git";

export type Worktree = { path: string; branch: string; target: string };

export type WorktreeOutcome = { ok: true; worktree: Worktree } | { ok: false; reason: string };

/** The branch of a ticket: one branch of its own, the same for every build of the ticket. */
export const branchOf = (ticketId: string): string => `werk-ticket/${ticketId}`;

const failed = (what: string, result: GitResult): string =>
  result.ok ? what : `${what}: ${result.stderr.trim() || `git exited ${result.code}`}`;

/**
 * Makes the worktree from the main line's tip. An earlier branch of the ticket is the start point
 * when it sits on top of the tip, or when the build follows a merge conflict (#build-conflict);
 * otherwise the branch starts again from the tip.
 */
export async function openWorktree(
  target: string,
  ticketId: string,
  /** True after a merge conflict: the ticket's own branch is the start even when the tip is not in it. */
  keepBranch = false,
): Promise<WorktreeOutcome> {
  const options = { cwd: target };
  const main = await readMainLine(options);
  if (main.kind === "missing-branch") {
    return { ok: false, reason: `the target ${target} has no main line` };
  }
  if (main.kind === "git-failure") {
    return { ok: false, reason: `git failed on the target: ${main.stderr.trim()}` };
  }
  const branch = branchOf(ticketId);
  let start = main.sha;
  const earlier = await runGit(
    ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`],
    options,
  );
  if (earlier.ok) {
    const above = await runGit(["merge-base", "--is-ancestor", main.sha, branch], options);
    if (keepBranch || above.ok) start = branch;
  }
  const path = mkdtempSync(join(tmpdir(), "werk-ticket-"));
  const added = await runWorktreeChange(
    ["worktree", "add", "--quiet", "-B", branch, path, start],
    options,
  );
  if (!added.ok) {
    rmSync(path, { recursive: true, force: true });
    return { ok: false, reason: failed("git could not make the worktree", added) };
  }
  return { ok: true, worktree: { path, branch, target } };
}

/** Makes a detached worktree at a commit, with no branch, so it moves no branch of the target. */
export async function openDetachedWorktree(
  target: string,
  commit: string,
): Promise<WorktreeOutcome> {
  const path = mkdtempSync(join(tmpdir(), "werk-heldout-"));
  const added = await runWorktreeChange(["worktree", "add", "--quiet", "--detach", path, commit], {
    cwd: target,
  });
  if (!added.ok) {
    rmSync(path, { recursive: true, force: true });
    return { ok: false, reason: failed("git could not make the worktree", added) };
  }
  return { ok: true, worktree: { path, branch: "", target } };
}

export const IDENTITY = [
  "-c",
  "user.name=werk",
  "-c",
  "user.email=werk@localhost",
  "-c",
  "commit.gpgsign=false",
];

/** Commits everything the agent left, as the commit of pass `n`, even when nothing changed. Returns the commit. */
export async function commitPass(
  worktree: Worktree,
  ticketId: string,
  n: number,
): Promise<{ ok: true; commit: string } | { ok: false; reason: string }> {
  const options = { cwd: worktree.path };
  const added = await runGit(["add", "-A"], options);
  if (!added.ok) return { ok: false, reason: failed("git add failed", added) };
  const committed = await runGit(
    [
      ...IDENTITY,
      "commit",
      "--quiet",
      "--no-verify",
      "--allow-empty",
      "-m",
      `werk build ${ticketId}: pass ${n}`,
    ],
    options,
  );
  if (!committed.ok) return { ok: false, reason: failed("git commit failed", committed) };
  const head = await runGit(["rev-parse", "HEAD"], options);
  if (!head.ok) return { ok: false, reason: failed("git rev-parse failed", head) };
  return { ok: true, commit: head.stdout.trim() };
}

/** The id of the code tree at HEAD, or undefined when git cannot read it. */
export async function treeOf(worktree: Worktree): Promise<string | undefined> {
  const tree = await runGit(["rev-parse", "HEAD^{tree}"], { cwd: worktree.path });
  return tree.ok ? tree.stdout.trim() : undefined;
}

/** Removes the worktree and keeps the branch. A worktree that is gone already is not an error. */
export async function removeWorktree(worktree: Worktree): Promise<void> {
  const options = { cwd: worktree.target };
  await runWorktreeChange(["worktree", "remove", "--force", worktree.path], options);
  rmSync(worktree.path, { recursive: true, force: true });
  await runWorktreeChange(["worktree", "prune"], options);
}

/**
 * Removes every worktree that still holds a ticket's branch, such as one that a killed build left.
 * The branch stays. A ticket with no such worktree is not an error.
 */
export async function releaseTicketWorktrees(target: string, ticketId: string): Promise<void> {
  const listed = await runGit(["worktree", "list", "--porcelain"], { cwd: target });
  if (!listed.ok) return;
  const wanted = `branch refs/heads/${branchOf(ticketId)}`;
  for (const block of listed.stdout.split("\n\n")) {
    const lines = block.split("\n");
    const path = lines.find((line) => line.startsWith("worktree "))?.slice("worktree ".length);
    if (path !== undefined && lines.includes(wanted)) {
      await removeWorktree({ path, branch: branchOf(ticketId), target });
    }
  }
}

/** Removes any worktree of the target that holds the branch, so a fresh worktree can take it. See #build-died. */
export async function releaseBranch(target: string, branch: string): Promise<void> {
  const options = { cwd: target };
  const listed = await runGit(["worktree", "list", "--porcelain"], options);
  if (!listed.ok) return;
  for (const block of listed.stdout.split("\n\n")) {
    const lines = block.split("\n");
    const path = lines.find((l) => l.startsWith("worktree "))?.slice("worktree ".length);
    if (path === undefined || path === target) continue;
    if (lines.includes(`branch refs/heads/${branch}`)) {
      await runWorktreeChange(["worktree", "remove", "--force", path], options);
      rmSync(path, { recursive: true, force: true });
    }
  }
  await runWorktreeChange(["worktree", "prune"], options);
}
