import { registerVerb } from '../verbs.ts'
import { caller, write } from '../write-verb.ts'

registerVerb({
  name: 'discard',
  summary: 'Drop a ghost with its ghost children and options, and the ghost sources that no other card cites',
  usage: 'discard <id> [--actor you|agent]',
  flags: { actor: 'string' },
  minArgs: 1,
  maxArgs: 1,
  run: (ctx) => write(ctx, 'map.discard', { id: ctx.args[0] as string, ...caller(ctx) }),
})
