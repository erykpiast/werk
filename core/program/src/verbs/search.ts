import { connectCore } from '../connect.ts'
import { formatMatches, formatWarnings } from '../format.ts'
import { CliError, EXIT } from '../registry.ts'
import { registerVerb } from '../verbs.ts'
import { call } from '../wire-client.ts'

const STATUSES = ['decided', 'open', 'proto'] as const

registerVerb({
  name: 'search',
  summary: 'List the cards that hold every term; with no term, the decided cards',
  usage: 'search ["term" ...] [--status decided|open|proto] [--under <id>]',
  flags: { status: 'string', under: 'string' },
  minArgs: 0,
  maxArgs: 50,
  async run(ctx) {
    const status = ctx.flags.status
    if (status !== undefined && !(STATUSES as readonly string[]).includes(status as string))
      throw new CliError(`--status is one of ${STATUSES.join(', ')}`)
    const { baseUrl } = await connectCore(ctx.cwd, ctx.env)
    const { matches, warnings } = await call(baseUrl, 'map.search', {
      terms: ctx.args,
      ...(status === undefined ? {} : { statuses: [status as (typeof STATUSES)[number]] }),
      ...(typeof ctx.flags.under === 'string' ? { under: ctx.flags.under } : {}),
    })
    ctx.out(formatWarnings(warnings) + formatMatches(matches))
    return EXIT.ok
  },
})
