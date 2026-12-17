import { actorOf } from '../../board-cli.ts'
import { connectCore } from '../../connect.ts'
import { EXIT } from '../../registry.ts'
import { registerSubverb } from '../../ticket-subverbs.ts'
import { call } from '../../wire-client.ts'

registerSubverb({
  name: 'place',
  summary: "Put a subtree's ticket folder on the board, or one ticket file of it with --ticket",
  usage: 'place <subtree-id> [--ticket <file>]',
  flags: { ticket: 'string' },
  minArgs: 1,
  maxArgs: 1,
  async run(ctx) {
    const { baseUrl } = await connectCore(ctx.cwd, ctx.env)
    const ticket = typeof ctx.flags.ticket === 'string' ? ctx.flags.ticket : undefined
    const { lines, failed } = await call(baseUrl, 'board.place', {
      subtree: ctx.args[0] as string,
      actor: actorOf(ctx.env),
      ...(ticket === undefined ? {} : { ticket }),
    })
    ctx.out(`${lines.join('\n')}\n`)
    return failed ? EXIT.failed : EXIT.ok
  },
})
