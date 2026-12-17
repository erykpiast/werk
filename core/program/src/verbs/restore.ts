import { registerVerb } from '../verbs.ts'
import { caller, write } from '../write-verb.ts'

registerVerb({
  name: 'restore',
  summary: 'Undo one removal: bring back exactly the nodes it took',
  usage: 'restore <id> [--actor you|agent]',
  flags: { actor: 'string' },
  minArgs: 1,
  maxArgs: 1,
  run: (ctx) => write(ctx, 'map.restore', { id: ctx.args[0] as string, ...caller(ctx) }),
})
