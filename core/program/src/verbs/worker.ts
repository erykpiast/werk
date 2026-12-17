import { connectCore } from '../connect.ts'
import { UsageError } from '../registry.ts'
import { registerVerb } from '../verbs.ts'
import { runWorker } from '../worker/main.ts'

registerVerb({
  name: 'worker',
  summary: 'Run the pipeline worker of one run, or of one Build press with --plan (the core starts it; a person uses `run`)',
  usage: 'worker <run> <subtree> [--budget <dollars>] [--plan <plan>]',
  flags: { budget: 'string', plan: 'string' },
  minArgs: 2,
  maxArgs: 2,
  async run(ctx) {
    const [run, subtree] = ctx.args as [string, string]
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(run)) throw new UsageError(`${run} is not a run id`)
    const { root, baseUrl } = await connectCore(ctx.cwd, ctx.env)
    const budget = ctx.flags.budget === undefined ? undefined : Number(ctx.flags.budget)
    if (budget !== undefined && !(Number.isFinite(budget) && budget > 0))
      throw new UsageError(`${String(ctx.flags.budget)} is not a budget in dollars`)
    const plan = typeof ctx.flags.plan === 'string' ? ctx.flags.plan : undefined
    if (plan !== undefined && !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(plan)) throw new UsageError(`${plan} is not a plan id`)
    return runWorker({
      baseUrl,
      root,
      run,
      subtree,
      ...(budget === undefined ? {} : { budget }),
      ...(plan === undefined ? {} : { plan }),
      out: ctx.out,
      err: ctx.err,
    })
  },
})
