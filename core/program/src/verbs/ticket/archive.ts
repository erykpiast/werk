import { actorOf, reasonOf } from '../../board-cli.ts'
import { connectCore } from '../../connect.ts'
import { EXIT } from '../../registry.ts'
import { registerSubverb } from '../../ticket-subverbs.ts'
import { call } from '../../wire-client.ts'

registerSubverb({
  name: 'archive',
  summary: 'Archive a ready, blocked or building ticket, with a reason',
  usage: 'archive <id> --reason "..."',
  flags: { reason: 'string' },
  minArgs: 1,
  maxArgs: 1,
  async run(ctx) {
    const reason = reasonOf(ctx)
    const { baseUrl } = await connectCore(ctx.cwd, ctx.env)
    const { ticket, from } = await call(baseUrl, 'board.archive', { id: ctx.args[0] as string, reason, actor: actorOf(ctx.env) })
    ctx.out(`${ticket.id} archived from ${from}\n`)
    return EXIT.ok
  },
})
