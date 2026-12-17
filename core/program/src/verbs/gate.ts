import { connectCore } from '../connect.ts'
import { EXIT, UsageError } from '../registry.ts'
import { call } from '../wire-client.ts'
import { registerVerb } from '../verbs.ts'
import { caller } from '../write-verb.ts'

registerVerb({
  name: 'gate',
  summary: 'Show G2 of a run, or pass it with approve --actor you (only the person approves)',
  usage: 'gate <run> [approve] [--actor you]',
  flags: { actor: 'string' },
  minArgs: 1,
  maxArgs: 2,
  async run(ctx) {
    const [run, verb] = ctx.args as [string, string | undefined]
    if (verb !== undefined && verb !== 'approve') throw new UsageError(`${verb} is not a gate operation: write approve`)
    const { baseUrl } = await connectCore(ctx.cwd, ctx.env)
    const answer = await call(baseUrl, 'run.gate', { run, ...(verb === 'approve' ? { approve: true } : {}), ...caller(ctx) })
    ctx.out(`${answer.lines.join('\n')}\n`)
    if (verb === undefined && answer.digest) ctx.out(`\n${answer.digest}`)
    return EXIT.ok
  },
})
