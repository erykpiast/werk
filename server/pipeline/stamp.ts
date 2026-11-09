// The stamp of a run or a build: which werk code ran it. See #pipe-stamp.
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Stamp } from "./fold";
import { PATCH_FOLDER } from "./log";

/** The repository of the running werk code. */
export const WERK_REPO = join(import.meta.dirname, "..", "..");

function git(repo: string, args: string[], okCodes = [0]): string {
  const run = Bun.spawnSync(["git", ...args], { cwd: repo });
  if (!okCodes.includes(run.exitCode)) {
    throw new Error(`git ${args[0]} failed: ${run.stderr.toString().trim()}`);
  }
  return run.stdout.toString();
}

/** Every uncommitted change of the code: tracked files against the commit, and new files in full. */
function uncommittedPatch(repo: string): string {
  const tracked = git(repo, ["diff", "HEAD", "--binary", "--", ".", ":(exclude).werk"]);
  const fresh = git(repo, ["ls-files", "--others", "--exclude-standard", "-z", "--", "."])
    .split("\0")
    .filter((file) => file !== "" && !file.startsWith(".werk/"))
    .sort();
  // A diff against nothing exits 1 when the file has content.
  const added = fresh.map((file) =>
    git(repo, ["diff", "--no-index", "--binary", "--", "/dev/null", file], [0, 1]),
  );
  return [tracked, ...added].join("");
}

/**
 * The stamp of the werk code in `repo`: its commit and, when the code has uncommitted changes, a hash
 * of them. The changes are kept as a patch under that hash in `patchDir`, beside the board.
 * A tree with changes is recorded, not refused.
 */
export function takeStamp(patchDir: string, repo: string = WERK_REPO): Stamp {
  const commit = git(repo, ["rev-parse", "HEAD"]).trim();
  const patch = uncommittedPatch(repo);
  if (patch === "") return { commit };
  const hash = createHash("sha256").update(patch).digest("hex").slice(0, 16);
  const folder = join(patchDir, PATCH_FOLDER);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, `${hash}.patch`), patch);
  return { commit, hash };
}
