import { registerVerb } from '../verbs.ts'
import { caller, write } from '../write-verb.ts'

registerVerb({
  name: 'remove',
  summary: 'Take a card out with its subtree. An agent proposes the removal, and the person accepts it',
  usage: 'remove <id> [--reparent] [--actor you|agent]',
  flags: { reparent: 'boolean', actor: 'string' },
  minArgs: 1,
  maxArgs: 1,
  run: (ctx) => write(ctx, 'map.remove', { id: ctx.args[0] as string, reparent: ctx.flags.reparent === true, ...caller(ctx) }),
})
