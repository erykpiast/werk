// The one argument parser for every verb. See #agents-cli-args and #agents-cli-name.

/** What a flag or a positional holds: an id loses one leading hash sign, text stays as written. */
export type ArgKind = "id" | "text";

export type FlagSpec = {
  name: string;
  /** A one-letter name written with one dash, as in `-n 5`. */
  short?: string;
  /** Omit for a flag that takes no value. */
  kind?: ArgKind;
  required?: boolean;
  /** A flag with no value after it, or one that is followed by another flag, holds an empty string. */
  optionalValue?: boolean;
  /** A flag given more than once keeps every value, joined with a newline, instead of the last. */
  repeatable?: boolean;
};

export type PositionalSpec = { name: string; kind: ArgKind; optional?: boolean };

export type ArgSpec = {
  verb: string;
  /** When set, the first argument must be one of these. */
  subverbs?: string[];
  positionals?: PositionalSpec[];
  /** Words after the positionals are kept in `rest` instead of refused. */
  rest?: boolean;
  flags?: FlagSpec[];
  /** Any flag that starts with this text is a text flag that the verb reads by its full name. */
  flagPrefix?: string;
};

export type Actor = "agent" | "you" | `agent-${string}`;

export type Call = {
  subverb?: string;
  positionals: Record<string, string>;
  /** The words after the positionals, for a verb that takes them. */
  rest?: string[];
  /** A flag with a value holds its value; a flag without one holds "true". */
  flags: Record<string, string>;
  actor: Actor;
};

export type Parsed = { ok: true; call: Call } | { ok: false; error: string };

export const ACTOR_FLAG = "actor";
export const PERSON_ACTOR: Actor = "you";
export const DEFAULT_ACTOR: Actor = "agent";
/** A named agent, such as agent-1, is an agent; only "you" is the person. */
const NAMED_AGENT = /^agent-[A-Za-z0-9_.-]+$/;

/** The command line's printed name. Every printed command starts with it. */
export const PROGRAM = "werk";

/** A card or ticket id: one leading hash sign is dropped. */
export function normalizeId(value: string): string {
  return value.startsWith("#") ? value.slice(1) : value;
}

/** The usage line of a verb. It starts with the word werk. */
export function usageLine(spec: ArgSpec): string {
  const parts: string[] = [PROGRAM, spec.verb];
  if (spec.subverbs && spec.subverbs.length > 0) parts.push(`<${spec.subverbs.join("|")}>`);
  for (const p of spec.positionals ?? []) {
    parts.push(p.optional ? `[<${p.name}>]` : `<${p.name}>`);
  }
  for (const f of spec.flags ?? []) {
    const body = f.kind === undefined ? `--${f.name}` : `--${f.name} <${f.kind}>`;
    parts.push(f.required ? body : `[${body}]`);
  }
  if (spec.flagPrefix !== undefined) parts.push(`[--${spec.flagPrefix}<id> <text>]`);
  parts.push(`[--${ACTOR_FLAG} <agent|you>]`);
  return parts.join(" ");
}

/** Reads one call. Any failure is a call that cannot be read, which the caller ends with exit 2. */
export function parseArgs(spec: ArgSpec, argv: string[]): Parsed {
  const flagSpecs = new Map<string, FlagSpec>();
  for (const f of spec.flags ?? []) flagSpecs.set(f.name, f);
  const flags: Record<string, string> = {};
  const words: string[] = [];
  let actor: Actor = DEFAULT_ACTOR;

  for (let i = 0; i < argv.length; i++) {
    let arg = argv[i] as string;
    const shortFlag = (spec.flags ?? []).find(
      (f) => f.short !== undefined && arg === `-${f.short}`,
    );
    if (shortFlag) arg = `--${shortFlag.name}`;
    if (!arg.startsWith("--") || arg === "--") {
      words.push(arg);
      continue;
    }
    const eq = arg.indexOf("=");
    const name = eq === -1 ? arg.slice(2) : arg.slice(2, eq);
    let value: string | undefined = eq === -1 ? undefined : arg.slice(eq + 1);
    const prefixed =
      spec.flagPrefix !== undefined &&
      name.startsWith(spec.flagPrefix) &&
      name.length > spec.flagPrefix.length;
    const flag = flagSpecs.get(name) ?? (prefixed ? { name, kind: "text" as const } : undefined);
    const isActor = name === ACTOR_FLAG;
    if (!flag && !isActor) return { ok: false, error: `unknown flag --${name}` };
    const kind: ArgKind | undefined = isActor ? "text" : flag?.kind;
    if (kind === undefined) {
      if (value !== undefined) return { ok: false, error: `flag --${name} takes no value` };
      flags[name] = "true";
      continue;
    }
    if (value === undefined && flag?.optionalValue) {
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("--")) value = "";
    }
    if (value === undefined) {
      if (i + 1 >= argv.length) return { ok: false, error: `flag --${name} needs a value` };
      i++;
      value = argv[i] as string;
    }
    if (isActor) {
      if (value !== PERSON_ACTOR && value !== DEFAULT_ACTOR && !NAMED_AGENT.test(value)) {
        return { ok: false, error: `unknown actor ${value}` };
      }
      actor = value as Actor;
      continue;
    }
    const kept = kind === "id" ? normalizeId(value) : value;
    const before = flags[name];
    flags[name] = flag?.repeatable && before !== undefined ? `${before}\n${kept}` : kept;
  }

  for (const f of spec.flags ?? []) {
    if (f.required && flags[f.name] === undefined) {
      return { ok: false, error: `missing flag --${f.name}` };
    }
  }

  let subverb: string | undefined;
  if (spec.subverbs && spec.subverbs.length > 0) {
    const first = words.shift();
    if (first === undefined) return { ok: false, error: "missing subverb" };
    if (!spec.subverbs.includes(first)) return { ok: false, error: `unknown subverb ${first}` };
    subverb = first;
  }

  const positionals: Record<string, string> = {};
  const specs = spec.positionals ?? [];
  for (const [index, p] of specs.entries()) {
    const word = words[index];
    if (word === undefined || word === "") {
      if (p.optional) continue;
      return { ok: false, error: `missing ${p.kind === "id" ? "id" : "argument"} <${p.name}>` };
    }
    positionals[p.name] = p.kind === "id" ? normalizeId(word) : word;
  }
  if (words.length > specs.length && !spec.rest) {
    return { ok: false, error: `unexpected argument ${words[specs.length]}` };
  }

  const call: Call = { positionals, flags, actor };
  if (subverb !== undefined) call.subverb = subverb;
  if (spec.rest) call.rest = words.slice(specs.length);
  return { ok: true, call };
}
