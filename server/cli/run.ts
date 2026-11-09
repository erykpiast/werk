// Runs one call of the command line and returns its exit code:
// 0 success, 1 a refused call, 2 a call that cannot be read. See #agents-cli-args.

import { existsSync } from "node:fs";
import { dirname } from "node:path";
import { findMapDir, openStore, WriteRefused } from "../map/store";
import { PERSON_ACTOR, PROGRAM, parseArgs, usageLine } from "./args";
import { loadVerbs } from "./load-verbs";
import { type Context, getVerb, type Io, Refused, registeredVerbs } from "./registry";

export const EXIT_OK = 0;
export const EXIT_REFUSED = 1;
export const EXIT_USAGE = 2;

function helpText(): string {
  const verbs = registeredVerbs();
  if (verbs.length === 0) return `${PROGRAM}: no verbs registered`;
  return verbs.map((v) => `${usageLine(v)}\n    ${v.summary}`).join("\n");
}

export type RunOptions = { verbsDir?: string; cwd?: string };

/** The context of a verb: the map at or above the folder, or a Refused when there is none. */
async function contextFor(io: Io, cwd: string, verb: string): Promise<Context> {
  // A pipeline agent works in a worktree with no map: its decision log setting names the project's map.
  const named = process.env.WERK_LOG;
  const dir =
    named !== undefined && named !== "" && existsSync(named) ? dirname(named) : findMapDir(cwd);
  if (dir === undefined) {
    throw new Refused(`${verb}: no map in ${cwd} or any folder above it; werk serve creates one`);
  }
  const map = await openStore(dir);
  return {
    map,
    read() {
      const folded = map.read();
      for (const { line, rule } of folded.setAside) io.out(`warning: log line ${line}: ${rule}`);
      return folded;
    },
  };
}

export async function runCli(argv: string[], io: Io, options: RunOptions = {}): Promise<number> {
  await loadVerbs(options.verbsDir);
  const [name, ...rest] = argv;
  if (name === undefined || name === "help") {
    io.out(helpText());
    return EXIT_OK;
  }
  // A subverb registers as "<verb> <subverb>", so the first two words find it. See #agents-cli-tickets.
  const sub = rest[0] === undefined ? undefined : getVerb(`${name} ${rest[0]}`);
  const verb = sub ?? getVerb(name);
  if (!verb) {
    io.err(`unknown verb ${name}\n${helpText()}`);
    return EXIT_USAGE;
  }
  const parsed = parseArgs(verb, sub ? rest.slice(1) : rest);
  if (!parsed.ok) {
    io.err(`${parsed.error}\n${usageLine(verb)}`);
    return EXIT_USAGE;
  }
  if (verb.personOnly && parsed.call.actor !== PERSON_ACTOR) {
    io.err(
      `${verb.verb} is for the person only. Run it with --actor ${PERSON_ACTOR} when they asked.`,
    );
    return EXIT_REFUSED;
  }
  try {
    const ctx = verb.noMap
      ? undefined
      : await contextFor(io, options.cwd ?? process.cwd(), verb.verb);
    return (await verb.run(parsed.call, io, ctx as Context)) ?? EXIT_OK;
  } catch (error) {
    if (error instanceof Refused || error instanceof WriteRefused) {
      io.err(error.message);
      return EXIT_REFUSED;
    }
    throw error;
  }
}
