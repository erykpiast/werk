// The rules a path must meet to be the project's target repository. See #build-target.
// Every git read goes through the git runner.
import { realpathSync, statSync } from "node:fs";
import { relative, resolve } from "node:path";
import { readMainLine, runGit } from "./git";

export type TargetCheck = { ok: true; path: string } | { ok: false; rule: string };

const MAIN_NAMES = ["main", "master"];

const real = (path: string): string => realpathSync(path);

/** True when `inner` is `outer` or lies under it. */
function within(outer: string, inner: string): boolean {
  const rel = relative(outer, inner);
  return rel === "" || (!rel.startsWith("..") && !rel.startsWith("/"));
}

/** Checks a path against the three target rules. `storeDir` is werk's store of the project. */
export async function checkTarget(rawPath: string, storeDir: string): Promise<TargetCheck> {
  const given = resolve(rawPath);
  let path: string;
  try {
    path = real(given);
    if (!statSync(path).isDirectory()) return { ok: false, rule: `${given} is not a folder` };
  } catch {
    return { ok: false, rule: `${given} is not a folder` };
  }
  const store = real(storeDir);
  if (within(store, path) || within(path, store)) {
    return { ok: false, rule: `${path} overlaps werk's store ${store}` };
  }

  const options = { cwd: path };
  const top = await runGit(["rev-parse", "--show-toplevel"], options);
  if (!top.ok) {
    return top.reason === "failed"
      ? { ok: false, rule: `${path} is not a git repository` }
      : { ok: false, rule: `git failed under load on ${path}: ${top.stderr.trim()}` };
  }
  if (real(top.stdout.trim()) !== path) {
    return {
      ok: false,
      rule: `${path} is a folder inside the repository ${top.stdout.trim()}, not its top folder`,
    };
  }

  const main = await readMainLine(options);
  if (main.kind === "found") return { ok: true, path };
  if (main.kind === "git-failure") {
    return { ok: false, rule: `git failed on ${path}: ${main.stderr.trim()}` };
  }
  // No branch named main or master. A repository with no commit yet may still name one in HEAD.
  const head = await runGit(["rev-parse", "--verify", "--quiet", "HEAD"], options);
  if (head.ok) return { ok: false, rule: noMainLine(path) };
  if (head.reason !== "failed" || head.code !== 1 || head.stderr.trim() !== "") {
    return { ok: false, rule: `git failed on ${path}: ${head.stderr.trim()}` };
  }
  const symbolic = await runGit(["symbolic-ref", "--short", "HEAD"], options);
  const name = symbolic.ok ? symbolic.stdout.trim() : "";
  if (MAIN_NAMES.includes(name)) return { ok: true, path };
  return { ok: false, rule: noMainLine(path) };
}

const noMainLine = (path: string): string =>
  `${path} has no main line: it needs a branch named main or master`;
