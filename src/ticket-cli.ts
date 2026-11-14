/**
 * `werk ticket <subverb>`: the agent's side of the board (#agents-cli-tickets). It finds the
 * subverb among the registered ones (#build-ticket-subverbs) and runs it; it holds no list of
 * them. The subverb modules must be loaded first, with `loadTicketSubverbs`.
 *
 * Returns the lines to print. Throws an Error whose message is the refusal, or a TicketExit.
 */
import { findTicketSubverb, ticketSubverbs, type TicketPaths } from './ticket-subverbs.ts'
import type { Flags } from './verbs.ts'

export function ticketCommand(positional: string[], flags: Flags, actor: 'you' | 'agent', paths: TicketPaths = {}): string[] {
  const [name, ...args] = positional
  const sub = name ? findTicketSubverb(name) : undefined
  if (!sub)
    throw new Error(
      `unknown ticket verb "${name ?? ''}". Use ${ticketSubverbs()
        .map((s) => s.name)
        .join(', ')}.`,
    )
  return sub.run({ args, flags, actor, paths })
}

/** The usage of the ticket verb: one line per registered subverb. */
export function ticketUsage(): string {
  return ticketSubverbs()
    .map((s) => s.summary)
    .join('\n  werk ')
}
