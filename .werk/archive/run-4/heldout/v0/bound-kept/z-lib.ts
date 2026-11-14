import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { werk } from "./b-lib.ts";

export * from "./b-lib.ts";
export { agentEnv, editSource, listener, sendChat } from "./x-lib.ts";

export const both = (r: { out: string; err: string }) => `${r.out}${r.err}`;

/** Runs a werk verb and fails the test with its words when the verb does not pass. */
export async function ok(dir: string, ...args: string[]) {
  const r = await werk(dir, ...args);
  if (r.code !== 0) throw new Error(`werk ${args.join(" ")}: exit ${r.code}: ${both(r).trim()}`);
  return r;
}

/** A scratch folder with a git repository and an empty map. */
export async function withMap<T>(body: (dir: string) => Promise<T>): Promise<T> {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "werk-z-")));
  try {
    Bun.spawnSync(["git", "init", "--quiet"], { cwd: dir });
    mkdirSync(join(dir, ".werk"));
    return await body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** A decided card with one option and a kill criterion: the ghost card and its option are accepted together, then the card is decided. */
export async function decided(dir: string, id: string, title: string, body: string, option: string) {
  await ok(dir, "add", id, "--title", title, "--body", body);
  await ok(dir, "add", `${id}:opt0`, "--kind", "option", "--title", option, "--why", "it was weighed");
  await ok(dir, "link", `${id}:opt0`, id, "--type", "alternative_to");
  await ok(dir, "accept", id, "--actor", "you");
  await ok(dir, "edit", id, "--who", "you");
  await ok(dir, "edit", id, "--no-basis", "it is a root requirement");
  await ok(dir, "kill", id, "--form", "revisit");
  await ok(dir, "status", id, "decided");
}
