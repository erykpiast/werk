import { registerVerb } from '../verbs.ts'
import { caller, need, write } from '../write-verb.ts'

registerVerb({
  name: 'move',
  summary: 'Move a card under another parent',
  usage: 'move <id> --parent <id> [--actor you|agent]',
  flags: { parent: 'string', actor: 'string' },
  minArgs: 1,
  maxArgs: 1,
  run: (ctx) => write(ctx, 'map.move', { id: ctx.args[0] as string, parent: need(ctx, 'parent'), ...caller(ctx) }),
})
