import { registerVerb } from '../verbs.ts'
import { UsageError, type VerbContext } from '../registry.ts'
import { caller, flag, need, write } from '../write-verb.ts'

const list = (ctx: VerbContext, name: string): string[] => {
  const value = ctx.flags[name]
  return Array.isArray(value) ? value : []
}

registerVerb({
  name: 'decide',
  summary: 'Record one decision that no card gives, for the ticket of a build, with its review condition and its basis',
  usage:
    'decide <ticket-id> --question <text> --option "<label> — <why>" [--option ...] --chosen <label> --rule <text> --why <text> --review <text> --card <id> [--card <id> --basis "<id> — <what the choice takes from it>" ...] [--unchallenged <why no other option was weighed>] [--actor you|agent]',
  flags: {
    question: 'string',
    option: 'list',
    chosen: 'string',
    rule: 'string',
    why: 'string',
    review: 'string',
    card: 'list',
    basis: 'list',
    unchallenged: 'string',
    actor: 'string',
  },
  minArgs: 1,
  maxArgs: 1,
  run(ctx) {
    const cards = list(ctx, 'card')
    if (cards.length === 0) throw new UsageError('missing flag --card: the first card is the one the decision refines')
    const unchallenged = flag(ctx, 'unchallenged')
    return write(ctx, 'run.decide', {
      ticket: ctx.args[0] as string,
      question: need(ctx, 'question'),
      options: list(ctx, 'option'),
      chosen: need(ctx, 'chosen'),
      rule: need(ctx, 'rule'),
      why: need(ctx, 'why'),
      review: need(ctx, 'review'),
      cards,
      basis: list(ctx, 'basis'),
      ...(unchallenged === undefined ? {} : { unchallenged }),
      ...caller(ctx),
    })
  },
})
