import type { FlagSpec, FlagValues } from './args.ts'

/** Exit codes. `failed` is a verb that ran and failed. `usage` is a call that the command line cannot read: it is refused before any verb runs. */
export const EXIT = { ok: 0, failed: 1, usage: 2 } as const

export interface VerbContext {
  args: string[]
  flags: FlagValues
  cwd: string
  env: Record<string, string | undefined>
  out(text: string): void
  err(text: string): void
}

export interface Verb {
  name: string
  summary: string
  /** The call as a person types it, such as `show <id>`. */
  usage: string
  flags?: FlagSpec
  minArgs?: number
  maxArgs?: number
  run(ctx: VerbContext): Promise<number>
}

export interface VerbRegistry {
  /** A second registration of a name replaces the first, so a hot reload of one verb module works. */
  register(verb: Verb): void
  get(name: string): Verb | undefined
  list(): Verb[]
}

export function createVerbRegistry(): VerbRegistry {
  const verbs = new Map<string, Verb>()
  return {
    register: (verb) => void verbs.set(verb.name, verb),
    get: (name) => verbs.get(name),
    list: () => [...verbs.values()].sort((a, b) => a.name.localeCompare(b.name)),
  }
}

/** An error whose message is for the person. The command line prints it and exits with the failed code. */
export class CliError extends Error {}

/** A wrong call: refused with the usage exit code. */
export class UsageError extends Error {}
