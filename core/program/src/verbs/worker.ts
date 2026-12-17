import { connectCore } from '../connect.ts'
import { UsageError } from '../registry.ts'
import { registerVerb } from '../verbs.ts'
import { runWorker } from '../worker/main.ts'

registerVerb({
  name: 'worker',
  summary: 'Run the pipeline worker of one run (the core starts it; a person uses `run`)',
  usage: 'worker <run> <subtree>',
  minArgs: 2,
  maxArgs: 2,
  async run(ctx) {
    const [run, subtree] = ctx.args as [string, string]
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(run)) throw new UsageError(`${run} is not a run id`)
    const { root, baseUrl } = await connectCore(ctx.cwd, ctx.env)
    return runWorker({ baseUrl, root, run, subtree, out: ctx.out, err: ctx.err })
  },
})
