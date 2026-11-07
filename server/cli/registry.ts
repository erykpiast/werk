// The verbs that registered themselves. See #how-verb-registry.
import type { ArgSpec, Call } from "./args";

/** A verb refuses a well-formed call by throwing this, with the rule it broke. */
export class Refused extends Error {}

export type Io = { out: (text: string) => void; err: (text: string) => void };

export type Verb = ArgSpec & {
  summary: string;
  /** Only a call that names the person as the actor runs. */
  personOnly?: boolean;
  /** Returns 0 on success. Throws Refused to refuse the call. */
  run: (call: Call, io: Io) => undefined | number | Promise<undefined | number>;
};

const verbs = new Map<string, Verb>();

/** A second registration of a name replaces the first. */
export function register(verb: Verb): void {
  verbs.set(verb.verb, verb);
}

export function getVerb(name: string): Verb | undefined {
  return verbs.get(name);
}

export function registeredVerbs(): Verb[] {
  return [...verbs.values()].sort((a, b) => a.verb.localeCompare(b.verb));
}

export function clearVerbs(): void {
  verbs.clear();
}
