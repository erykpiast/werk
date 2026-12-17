import { registerVerb } from '../verbs.ts'
import { caller, write } from '../write-verb.ts'

registerVerb({
  name: 'accept',
  summary: 'Make a ghost real, with its ghost parents, options and sources. Only the person accepts: add --actor you',
  usage: 'accept <id> --actor you',
  flags: { actor: 'string' },
  minArgs: 1,
  maxArgs: 1,
  run: (ctx) => write(ctx, 'map.accept', { id: ctx.args[0] as string, ...caller(ctx) }),
})
