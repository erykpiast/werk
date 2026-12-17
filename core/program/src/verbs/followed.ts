import { registerVerb } from '../verbs.ts'
import { caller, need, write } from '../write-verb.ts'

registerVerb({
  name: 'followed',
  summary: 'Close a card obligation with the record of no new decision, naming the decided cards the pass followed',
  usage: 'followed <obligation-id> --cards <id>,<id>... [--actor you|agent]',
  flags: { cards: 'string', actor: 'string' },
  minArgs: 1,
  maxArgs: 1,
  run: (ctx) =>
    write(ctx, 'run.followed', {
      obligation: ctx.args[0] as string,
      cards: need(ctx, 'cards')
        .split(',')
        .map((id) => id.trim())
        .filter((id) => id !== ''),
      ...caller(ctx),
    }),
})
