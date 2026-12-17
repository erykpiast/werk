import { registerVerb } from '../verbs.ts'
import { caller, flag, write } from '../write-verb.ts'

registerVerb({
  name: 'edit',
  summary: 'Change the body or the why of an open or proto card, or set who decides or a waiver',
  usage: 'edit <id> [--body <text>] [--why <text>] [--who you|me|prototype] [--no-basis <why>] [--unchallenged <why>] [--actor you|agent]',
  flags: { body: 'string', why: 'string', who: 'string', 'no-basis': 'string', unchallenged: 'string', actor: 'string' },
  minArgs: 1,
  maxArgs: 1,
  run: (ctx) =>
    write(ctx, 'map.edit', {
      id: ctx.args[0] as string,
      body: flag(ctx, 'body'),
      why: flag(ctx, 'why'),
      who: flag(ctx, 'who'),
      noBasis: flag(ctx, 'no-basis'),
      unchallenged: flag(ctx, 'unchallenged'),
      ...caller(ctx),
    }),
})
