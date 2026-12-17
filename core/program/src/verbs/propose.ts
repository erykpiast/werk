import { registerVerb } from '../verbs.ts'
import { caller, flag, write } from '../write-verb.ts'

registerVerb({
  name: 'propose',
  summary:
    'Stage one change of words, who decides, a waiver or a link reason on a real card. The person accepts it with accept or drops it with discard',
  usage:
    'propose <id> [--title <text>] [--why <text>] [--ops \'[{"tag":"kept|elaborated|new|removed",...}]\'] [--who you|me|prototype] [--no-basis <why>] [--unchallenged <why>] [--depends-why <target>="<reason>" ...] [--actor you|agent]',
  flags: {
    title: 'string',
    why: 'string',
    ops: 'string',
    who: 'string',
    'no-basis': 'string',
    unchallenged: 'string',
    'depends-why': 'list',
    actor: 'string',
  },
  minArgs: 1,
  maxArgs: 1,
  run: (ctx) => {
    const reasons = ctx.flags['depends-why']
    return write(ctx, 'map.propose', {
      id: ctx.args[0] as string,
      title: flag(ctx, 'title'),
      why: flag(ctx, 'why'),
      ops: flag(ctx, 'ops'),
      who: flag(ctx, 'who'),
      noBasis: flag(ctx, 'no-basis'),
      unchallenged: flag(ctx, 'unchallenged'),
      dependsWhy: Array.isArray(reasons) ? reasons : undefined,
      ...caller(ctx),
    })
  },
})
