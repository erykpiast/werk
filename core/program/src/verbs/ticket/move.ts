import { actorOf, reasonOf } from '../../board-cli.ts'
import { connectCore } from '../../connect.ts'
import { EXIT } from '../../registry.ts'
import { registerSubverb } from '../../ticket-subverbs.ts'
import { call } from '../../wire-client.ts'

registerSubverb({
  name: 'move',
  summary: 'Move a ticket to blocked or ready, with a reason',
  usage: 'move <id> blocked|ready --reason "..."',
  flags: { reason: 'string' },
  minArgs: 2,
  maxArgs: 2,
  async run(ctx) {
    const [id, to] = ctx.args as [string, string]
    const reason = reasonOf(ctx)
    const { baseUrl } = await connectCore(ctx.cwd, ctx.env)
    const { ticket } = await call(baseUrl, 'board.move', { id, to, reason, actor: actorOf(ctx.env) })
    ctx.out(`${ticket.id} is in ${ticket.column}\n`)
    return EXIT.ok
  },
})
