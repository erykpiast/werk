import { registerVerb } from '../verbs.ts'
import { caller, flag, need, write } from '../write-verb.ts'

registerVerb({
  name: 'link',
  summary: 'Link two nodes; a link of a ghost is held until both ends are real',
  usage: 'link <from> <to> --type refines|depends_on|supported_by|alternative_to [--why <text>] [--actor you|agent]',
  flags: { type: 'string', why: 'string', actor: 'string' },
  minArgs: 2,
  maxArgs: 2,
  run: (ctx) => {
    const [from, to] = ctx.args as [string, string]
    return write(ctx, 'map.link', { from, to, type: need(ctx, 'type'), why: flag(ctx, 'why'), ...caller(ctx) })
  },
})
