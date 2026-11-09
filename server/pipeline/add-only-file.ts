// Merges one conflicted file of an open git merge by keeping both sides' added lines.
// See #build-conflict-add-only. The merge queue and the tip merge of a pass both use it.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { mergeAddOnly } from "./add-only-merge";
import { runGit } from "./git";

/** Merges the conflicted file inside the tree. False when a side changed or removed a base line. */
export async function mergeConflictedFile(tree: string, file: string): Promise<boolean> {
  const options = { cwd: tree };
  const [base, ours, theirs] = await Promise.all(
    [1, 2, 3].map((stage) => runGit(["show", `:${stage}:${file}`], options)),
  );
  // A file with no base, or one that a side deleted, has nothing to compare against.
  if (!base?.ok || !ours?.ok || !theirs?.ok) return false;
  const merged = mergeAddOnly(base.stdout, ours.stdout, theirs.stdout);
  if (merged === undefined) return false;
  writeFileSync(join(tree, file), merged);
  return (await runGit(["add", "--", file], options)).ok;
}
