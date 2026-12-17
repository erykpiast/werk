import { connectCore } from '../connect.ts'
import { formatMarkList } from '../format.ts'
import { EXIT, UsageError } from '../registry.ts'
import { registerVerb } from '../verbs.ts'
import { call } from '../wire-client.ts'
import { flag } from '../write-verb.ts'

const KINDS = ['stale', 'paused', 'waiting']

registerVerb({
  name: 'stale',
  summary: 'List the marked cards in fix order with their traces, then the waiting cards; it writes nothing',
  usage: 'stale [<id>] [--kind stale|paused|waiting]',
  flags: { kind: 'string' },
  maxArgs: 1,
  async run(ctx) {
    const kind = flag(ctx, 'kind')
    if (kind !== undefined && !KINDS.includes(kind)) throw new UsageError('--kind is stale, paused or waiting')
    const { baseUrl } = await connectCore(ctx.cwd, ctx.env)
    const { entries } = await call(baseUrl, 'map.stale', { id: ctx.args[0] })
    ctx.out(formatMarkList(kind === undefined ? entries : entries.filter((entry) => entry.kind === kind)))
    return EXIT.ok
  },
})
