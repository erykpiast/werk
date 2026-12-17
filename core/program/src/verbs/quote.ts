import { UsageError } from '../registry.ts'
import { registerVerb } from '../verbs.ts'
import { caller, flag, write } from '../write-verb.ts'

registerVerb({
  name: 'quote',
  summary: 'Quote exact words of a conversation as an excerpt that a card cites',
  usage: 'quote <card-id> <conversation> <words> | quote <card-id> <conversation> --text <words> [--actor you|agent]',
  flags: { text: 'string', actor: 'string' },
  minArgs: 2,
  maxArgs: 3,
  run(ctx) {
    const [card, conversation, last] = ctx.args as [string, string, string | undefined]
    const flagged = flag(ctx, 'text')
    if (last !== undefined && flagged !== undefined) throw new UsageError('give the words as the last argument or with --text, not both')
    const text = last ?? flagged
    if (text === undefined) throw new UsageError('missing the words to quote')
    return write(ctx, 'map.quote', { card, conversation, text, ...caller(ctx) })
  },
})
