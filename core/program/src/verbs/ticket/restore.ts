import { actorOf, reasonOf } from '../../board-cli.ts'
import { connectCore } from '../../connect.ts'
import { EXIT } from '../../registry.ts'
import { registerSubverb } from '../../ticket-subverbs.ts'
import { call } from '../../wire-client.ts'

registerSubverb({
  name: 'restore',
  summary: 'Restore an archived ticket to the column it left, by id or by the number after the slash',
  usage: 'restore <id|number> --reason "..."',
  flags: { reason: 'string' },
  minArgs: 1,
  maxArgs: 1,
  async run(ctx) {
    const reason = reasonOf(ctx)
    const { baseUrl } = await connectCore(ctx.cwd, ctx.env)
    const { ticket } = await call(baseUrl, 'board.restore', { id: ctx.args[0] as string, reason, actor: actorOf(ctx.env) })
    ctx.out(`${ticket.id} restored to ${ticket.column}\n`)
    return EXIT.ok
  },
})
