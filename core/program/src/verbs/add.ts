import { registerVerb } from '../verbs.ts'
import { caller, flag, need, write } from '../write-verb.ts'

registerVerb({
  name: 'add',
  summary: 'Propose a card, an option or a source as a ghost',
  usage:
    'add <id> --title <text> [--kind card|option|source] [--why <text>] [--body <text>] [--parent <id>] [--status open|proto] [--who you|me|prototype] [--no-basis <why>] [--unchallenged <why>] [--why_not <text>] [--url <url>] [--finding <text>] [--obligation <id>] [--actor you|agent]',
  flags: {
    title: 'string',
    kind: 'string',
    why: 'string',
    body: 'string',
    parent: 'string',
    status: 'string',
    who: 'string',
    'no-basis': 'string',
    unchallenged: 'string',
    why_not: 'string',
    url: 'string',
    finding: 'string',
    obligation: 'string',
    actor: 'string',
  },
  minArgs: 1,
  maxArgs: 1,
  run: (ctx) =>
    write(ctx, 'map.add', {
      id: ctx.args[0] as string,
      title: need(ctx, 'title'),
      kind: flag(ctx, 'kind'),
      why: flag(ctx, 'why'),
      body: flag(ctx, 'body'),
      parent: flag(ctx, 'parent'),
      status: flag(ctx, 'status'),
      who: flag(ctx, 'who'),
      noBasis: flag(ctx, 'no-basis'),
      unchallenged: flag(ctx, 'unchallenged'),
      whyNot: flag(ctx, 'why_not'),
      url: flag(ctx, 'url'),
      finding: flag(ctx, 'finding'),
      obligation: flag(ctx, 'obligation'),
      ...caller(ctx),
    }),
})
