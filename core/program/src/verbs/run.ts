import { normalizeId } from '@werk/map'
import { actorOf } from '../board-cli.ts'
import { connectCore } from '../connect.ts'
import { CliError, EXIT } from '../registry.ts'
import { call } from '../wire-client.ts'
import { registerVerb } from '../verbs.ts'

const POLL_MS = 250

registerVerb({
  name: 'run',
  summary:
    "Start the merge loop over a subtree's placed tickets, or resume it; --budget caps what the run spends; --wait waits for its end, --stop stops it",
  usage: 'run <subtree-id> [--budget <dollars>] [--wait] [--stop]',
  flags: { wait: 'boolean', stop: 'boolean', budget: 'string' },
  minArgs: 1,
  maxArgs: 1,
  async run(ctx) {
    const { baseUrl } = await connectCore(ctx.cwd, ctx.env)
    const subtree = normalizeId(ctx.args[0] as string)
    const actor = actorOf(ctx.env)

    if (ctx.flags.stop) {
      const open = (await call(baseUrl, 'board.list', {})).runs.filter((run) => run.subtree === subtree && !run.endedAt).at(-1)
      if (!open) throw new CliError(`no run of #${subtree} is open`)
      ctx.out(`${(await call(baseUrl, 'run.stop', { run: open.id, actor })).lines.join('\n')}\n`)
      return EXIT.ok
    }

    const budget = ctx.flags.budget === undefined ? undefined : Number(ctx.flags.budget)
    if (budget !== undefined && !(Number.isFinite(budget) && budget > 0)) throw new CliError(`${String(ctx.flags.budget)} is not a budget in dollars`)
    const started = await call(baseUrl, 'run.start', { subtree, actor, ...(budget === undefined ? {} : { budget }) })
    ctx.out(`${started.lines.join('\n')}\n`)
    if (!ctx.flags.wait) return EXIT.ok

    // The run is over when it ended, or when its loop stopped without ending it.
    for (;;) {
      const run = (await call(baseUrl, 'board.list', {})).runs.find((r) => r.id === started.run)
      if (run?.endedAt) {
        ctx.out(`${run.digest ?? ''}G2 of run ${run.id} is open: \`werk gate ${run.id} approve --actor you\` passes it\n`)
        return EXIT.ok
      }
      if (!run || run.pid === null) {
        ctx.err(`werk: run ${started.run} stopped${run?.stopped ? `: ${run.stopped}` : ''}\n`)
        return EXIT.failed
      }
      await Bun.sleep(POLL_MS)
    }
  },
})
