import { registerVerb } from '../verbs.ts'
import { caller, flag, write } from '../write-verb.ts'

registerVerb({
  name: 'kill-state',
  summary: 'Record the state of one kill criterion, by its number',
  usage: 'kill-state <id> <n> monitored|unmonitored|fired [--detail <text>] [--actor you|agent]',
  flags: { detail: 'string', actor: 'string' },
  minArgs: 3,
  maxArgs: 3,
  run: (ctx) =>
    write(ctx, 'map.kill-state', {
      id: ctx.args[0] as string,
      n: ctx.args[1] as string,
      state: ctx.args[2] as string,
      detail: flag(ctx, 'detail'),
      ...caller(ctx),
    }),
})
