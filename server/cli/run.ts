// Runs one call of the command line and returns its exit code:
// 0 success, 1 a refused call, 2 a call that cannot be read. See #agents-cli-args.
import { PERSON_ACTOR, PROGRAM, parseArgs, usageLine } from "./args";
import { loadVerbs } from "./load-verbs";
import { getVerb, type Io, Refused, registeredVerbs } from "./registry";

export const EXIT_OK = 0;
export const EXIT_REFUSED = 1;
export const EXIT_USAGE = 2;

function helpText(): string {
  const verbs = registeredVerbs();
  if (verbs.length === 0) return `${PROGRAM}: no verbs registered`;
  return verbs.map((v) => `${usageLine(v)}\n    ${v.summary}`).join("\n");
}

export async function runCli(argv: string[], io: Io, verbsDir?: string): Promise<number> {
  await loadVerbs(verbsDir);
  const [name, ...rest] = argv;
  if (name === undefined || name === "help") {
    io.out(helpText());
    return EXIT_OK;
  }
  const verb = getVerb(name);
  if (!verb) {
    io.err(`unknown verb ${name}\n${helpText()}`);
    return EXIT_USAGE;
  }
  const parsed = parseArgs(verb, rest);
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
    return (await verb.run(parsed.call, io)) ?? EXIT_OK;
  } catch (error) {
    if (error instanceof Refused) {
      io.err(error.message);
      return EXIT_REFUSED;
    }
    throw error;
  }
}
