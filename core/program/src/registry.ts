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
  /** The call as a person types it, such as `show <id>`. A verb with subverbs builds it from the ones registered. */
  readonly usage: string
  flags?: FlagSpec
  /** A verb with subverbs reads its own arguments: the command line passes them on as they were typed. */
  rawArgs?: boolean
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

/** What is wrong with the count of positional arguments of a call, or undefined when the count fits. */
export function argumentProblem(verb: Pick<Verb, 'minArgs' | 'maxArgs'>, positional: string[]): string | undefined {
  if (positional.length < (verb.minArgs ?? 0)) return 'missing argument'
  if (positional.length > (verb.maxArgs ?? 0)) return `unexpected argument ${positional[verb.maxArgs ?? 0]}`
  return undefined
}
