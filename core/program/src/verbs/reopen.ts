import { registerVerb } from '../verbs.ts'
import { caller, flag, write } from '../write-verb.ts'

registerVerb({
  name: 'reopen',
  summary: 'Reopen a decided or postponed card; invalidated and rejected mark the next hop stale, postponed pauses everything downstream',
  usage: 'reopen <id> [--reason postponed|invalidated|rejected] [--why <text>] [--actor you|agent]',
  flags: { reason: 'string', why: 'string', actor: 'string' },
  minArgs: 1,
  maxArgs: 1,
  run: (ctx) => write(ctx, 'map.reopen', { id: ctx.args[0] as string, reason: flag(ctx, 'reason'), why: flag(ctx, 'why'), ...caller(ctx) }),
})
