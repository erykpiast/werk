// The cleaned environment for every process a test starts.
// Pure: it takes an environment and returns a new one; test/setup.ts applies it.
import { delimiter } from "node:path";

/** Name prefixes of the settings that point at real data or at the person's agent account. */
export const REMOVED_PREFIXES = ["WERK_", "AGENT_", "CLAUDE", "ANTHROPIC_", "GIT_"];

/** The program name of the real agent, under which the fake is found. */
export const AGENT_PROGRAM = "claude";

export type Env = Record<string, string | undefined>;

/** Settings that a held-out run hands to a bound test: the base folder it copies, which is no real data. */
const KEPT = ["WERK_HELDOUT_BASE", "WERK_HELDOUT_TREE"];

export function cleanEnv(env: Env, home: string, fakeDir: string): Record<string, string> {
  const clean: Record<string, string> = {};
  for (const [name, value] of Object.entries(env)) {
    if (value === undefined) continue;
    if (!KEPT.includes(name) && REMOVED_PREFIXES.some((prefix) => name.startsWith(prefix)))
      continue;
    clean[name] = value;
  }
  clean.HOME = home;
  const rest = (clean.PATH ?? "").split(delimiter).filter((dir) => dir !== "" && dir !== fakeDir);
  clean.PATH = [fakeDir, ...rest].join(delimiter);
  return clean;
}

export function fakeIsFirst(path: string | undefined, fakeDir: string): boolean {
  return (path ?? "").split(delimiter)[0] === fakeDir;
}

/** Throws a clear error when the fake agent is not first on the program search list. */
export function assertFakeFirst(path: string | undefined, fakeDir: string): void {
  if (fakeIsFirst(path, fakeDir)) return;
  throw new Error(
    `The fake agent folder ${fakeDir} is not first on the program search list (PATH). ` +
      "Refusing to start: run this through the test task so the environment is cleaned first.",
  );
}
