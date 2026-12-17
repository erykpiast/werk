import { UsageError, type VerbContext } from './registry.ts'

/** The actor that a board write records. The command line is the agent's interface, so an agent is the default. */
export const actorOf = (env: Record<string, string | undefined>): string => (env.WERK_ACTOR?.trim() ? env.WERK_ACTOR.trim() : 'agent')

/** The `--reason` of a call. A call with no such flag cannot be read; an empty reason is for the board to refuse with its rule. */
export function reasonOf(ctx: VerbContext): string {
  const reason = ctx.flags.reason
  if (typeof reason !== 'string') throw new UsageError('this operation needs --reason "<why>"')
  return reason
}
