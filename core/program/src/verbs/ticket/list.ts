import { connectCore } from '../../connect.ts'
import { formatBoard } from '../../format.ts'
import { EXIT } from '../../registry.ts'
import { registerSubverb } from '../../ticket-subverbs.ts'
import { call } from '../../wire-client.ts'

registerSubverb({
  name: 'list',
  summary: 'Print each column with its tickets, the archived tickets, and every set-aside board line',
  usage: 'list',
  async run(ctx) {
    const { baseUrl } = await connectCore(ctx.cwd, ctx.env)
    ctx.out(formatBoard(await call(baseUrl, 'board.list', {})))
    return EXIT.ok
  },
})
