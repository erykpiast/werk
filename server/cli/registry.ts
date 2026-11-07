// The verbs that registered themselves. See #how-verb-registry.
import type { MapStore } from "../map/store";
import type { ArgSpec, Call } from "./args";

/** A verb refuses a well-formed call by throwing this, with the rule it broke. */
export class Refused extends Error {}

export type Io = { out: (text: string) => void; err: (text: string) => void };

/** What a verb gets besides its call: the map it found. Reading it prints the set-aside warnings. */
export type Context = {
  map: MapStore;
  /** Folds the map and prints one warning per set-aside line before the verb's own output. */
  read: () => ReturnType<MapStore["read"]>;
};

export type Verb = ArgSpec & {
  summary: string;
  /** The verb works without a map and finds none. Only the serve verb sets it. */
  noMap?: boolean;
  /** Only a call that names the person as the actor runs. */
  personOnly?: boolean;
  /** Returns 0 on success. Throws Refused to refuse the call. The context is absent when noMap. */
  run: (call: Call, io: Io, ctx: Context) => undefined | number | Promise<undefined | number>;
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
