import { registerVerb } from '../verbs.ts'
import { caller, flag, write } from '../write-verb.ts'

registerVerb({
  name: 'kill',
  summary: 'Add one kill criterion to a card, in one form',
  usage:
    'kill <id> --form metric|manual|no-metric|revisit [--source <text> --metric <text> --threshold <text> --window <text> --min-sample <n>] [--text <text>] [--reason unclear|cheap|slow|values|constraint] [--review-date YYYY-MM-DD] [--fallback <opt-id>] [--clear] [--actor you|agent]',
  flags: {
    form: 'string',
    source: 'string',
    metric: 'string',
    threshold: 'string',
    window: 'string',
    'min-sample': 'string',
    text: 'string',
    reason: 'string',
    'review-date': 'string',
    fallback: 'string',
    clear: 'boolean',
    actor: 'string',
  },
  minArgs: 1,
  maxArgs: 1,
  run: (ctx) =>
    write(ctx, 'map.kill', {
      id: ctx.args[0] as string,
      form: flag(ctx, 'form'),
      source: flag(ctx, 'source'),
      metric: flag(ctx, 'metric'),
      threshold: flag(ctx, 'threshold'),
      window: flag(ctx, 'window'),
      minSample: flag(ctx, 'min-sample'),
      text: flag(ctx, 'text'),
      reason: flag(ctx, 'reason'),
      reviewDate: flag(ctx, 'review-date'),
      fallback: flag(ctx, 'fallback'),
      clear: ctx.flags.clear === true,
      ...caller(ctx),
    }),
})
