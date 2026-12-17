import { registerVerb } from '../verbs.ts'
import { caller, write } from '../write-verb.ts'

registerVerb({
  name: 'retitle',
  summary: 'Change the title of an open or proto card',
  usage: 'retitle <id> <new title> [--actor you|agent]',
  flags: { actor: 'string' },
  minArgs: 2,
  maxArgs: 2,
  run: (ctx) => {
    const [id, title] = ctx.args as [string, string]
    return write(ctx, 'map.retitle', { id, title, ...caller(ctx) })
  },
})
