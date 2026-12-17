import { registerVerb } from '../verbs.ts'
import { caller, write } from '../write-verb.ts'

registerVerb({
  name: 'say',
  summary: 'Add a note to the thread of a node that is in the map, a ghost included',
  usage: 'say <id> <text> [--actor you|agent]',
  flags: { actor: 'string' },
  minArgs: 2,
  maxArgs: 2,
  run: (ctx) => write(ctx, 'map.say', { id: ctx.args[0] as string, text: ctx.args[1] as string, ...caller(ctx) }),
})
