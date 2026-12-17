import { registerVerb } from '../verbs.ts'
import { caller, write } from '../write-verb.ts'

registerVerb({
  name: 'status',
  summary: 'Move a card to open, proto or decided; a move to decided runs the decide check',
  usage: 'status <id> decided|open|proto [--actor you|agent]',
  flags: { actor: 'string' },
  minArgs: 2,
  maxArgs: 2,
  run: (ctx) => write(ctx, 'map.status', { id: ctx.args[0] as string, status: ctx.args[1] as string, ...caller(ctx) }),
})
