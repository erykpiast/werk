// Merges the main line's tip into a ticket's branch. See #build-tip-in and #build-conflict-add-only.
// A conflict that only adds lines on both sides is merged by keeping both. Any other conflict stays
// open in the worktree for the next pass.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { mergeAddOnly } from "./add-only-merge";
import { type GitResult, readMainLine, runGit } from "./git";
import type { Worktree } from "./worktree";

export type TipIn =
  | { kind: "unmoved" }
  | { kind: "merged"; tip: string }
  | { kind: "conflict"; files: string[]; output: string }
  | { kind: "broken"; reason: string };

const IDENTITY = [
  "-c",
  "user.name=werk",
  "-c",
  "user.email=werk@localhost",
  "-c",
  "commit.gpgsign=false",
];

const failed = (what: string, result: Extract<GitResult, { ok: false }>): string =>
  `${what}: ${result.stderr.trim() || `git exited ${result.code}`}`;

/** Merges one conflicted file by keeping both sides' added lines. False when a side changed a base line. */
async function mergeFile(worktree: Worktree, file: string): Promise<boolean> {
  const options = { cwd: worktree.path };
  const [base, ours, theirs] = await Promise.all(
    [1, 2, 3].map((stage) => runGit(["show", `:${stage}:${file}`], options)),
  );
  // A file with no base, or one that a side deleted, has nothing to compare against.
  if (!base?.ok || !ours?.ok || !theirs?.ok) return false;
  const merged = mergeAddOnly(base.stdout, ours.stdout, theirs.stdout);
  if (merged === undefined) return false;
  writeFileSync(join(worktree.path, file), merged);
  return (await runGit(["add", "--", file], options)).ok;
}

/** Merges the main line's current tip into the worktree's branch. Nothing is merged when the tip is already in. */
export async function mergeTip(worktree: Worktree): Promise<TipIn> {
  const target = { cwd: worktree.target };
  const options = { cwd: worktree.path };
  const main = await readMainLine(target);
  if (main.kind !== "found") {
    return {
      kind: "broken",
      reason:
        main.kind === "git-failure"
          ? `git failed on the target: ${main.stderr.trim()}`
          : `the target ${worktree.target} has no main line`,
    };
  }
  const inside = await runGit(["merge-base", "--is-ancestor", main.sha, "HEAD"], options);
  if (inside.ok) return { kind: "unmoved" };
  if (inside.reason === "git-failure" || inside.code !== 1) {
    return { kind: "broken", reason: failed("git merge-base failed", inside) };
  }

  const merge = await runGit(
    [
      ...IDENTITY,
      "merge",
      "--no-edit",
      "--no-verify",
      "-m",
      `werk: merge ${main.branch}`,
      main.sha,
    ],
    options,
  );
  if (merge.ok) return { kind: "merged", tip: main.sha };

  const listed = await runGit(["diff", "--name-only", "--diff-filter=U"], options);
  if (!listed.ok) return { kind: "broken", reason: failed("git diff failed", listed) };
  const conflicted = listed.stdout.split("\n").filter((line) => line !== "");
  if (conflicted.length === 0) {
    // The merge failed with no conflicted file: it never started.
    return { kind: "broken", reason: failed("git merge failed", merge) };
  }
  const open: string[] = [];
  for (const file of conflicted) {
    if (!(await mergeFile(worktree, file))) open.push(file);
  }
  if (open.length === 0) {
    const done = await runGit([...IDENTITY, "commit", "--no-edit", "--no-verify"], options);
    if (!done.ok) return { kind: "broken", reason: failed("git commit failed", done) };
    return { kind: "merged", tip: main.sha };
  }
  return {
    kind: "conflict",
    files: open,
    output: [
      `git could not merge the main line's tip ${main.sha} into the branch.`,
      "These files conflict, and the merge stays open in the worktree:",
      ...open.map((file) => `- ${file}`),
    ].join("\n"),
  };
}
