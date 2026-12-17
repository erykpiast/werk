import { registerVerb } from '../verbs.ts'
import { caller, need, write } from '../write-verb.ts'

registerVerb({
  name: 'unlink',
  summary: 'Take one link out of the map; the log keeps it',
  usage: 'unlink <from> <to> --type refines|depends_on|supported_by|alternative_to [--actor you|agent]',
  flags: { type: 'string', actor: 'string' },
  minArgs: 2,
  maxArgs: 2,
  run: (ctx) => {
    const [from, to] = ctx.args as [string, string]
    return write(ctx, 'map.unlink', { from, to, type: need(ctx, 'type'), ...caller(ctx) })
  },
})
