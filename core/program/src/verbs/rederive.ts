import { registerVerb } from '../verbs.ts'
import { caller, flag, write } from '../write-verb.ts'

registerVerb({
  name: 'rederive',
  summary: 'Clear the stale marks of a card by confirming every depends_on link it read; a card with no mark writes nothing',
  usage: 'rederive <id> [--confirm <id>,<id>...] [--status decided] [--actor you|agent]',
  flags: { confirm: 'string', status: 'string', actor: 'string' },
  minArgs: 1,
  maxArgs: 1,
  run: (ctx) =>
    write(ctx, 'map.rederive', {
      id: ctx.args[0] as string,
      confirm: (flag(ctx, 'confirm') ?? '')
        .split(',')
        .map((id) => id.trim())
        .filter((id) => id !== ''),
      status: flag(ctx, 'status'),
      ...caller(ctx),
    }),
})
