import { actorOf } from '../../board-cli.ts'
import { connectCore } from '../../connect.ts'
import { EXIT, UsageError } from '../../registry.ts'
import { registerSubverb } from '../../ticket-subverbs.ts'
import { call } from '../../wire-client.ts'

registerSubverb({
  name: 'cause',
  summary: "Name the cause of a ticket's last failure, with the reason, the question of a spec gap or the grader lines of a false finding",
  usage:
    'cause <id> --cause <builder-error|test-is-wrong|spec-gap|false-finding|conflict> --reason "..." [--question "..."] [--line "<grader line> — <reason>" ...]',
  flags: { cause: 'string', reason: 'string', question: 'string', line: 'list' },
  minArgs: 1,
  maxArgs: 1,
  async run(ctx) {
    const { cause, reason, question, line } = ctx.flags
    if (typeof cause !== 'string') throw new UsageError('this operation needs --cause <cause>')
    if (typeof reason !== 'string') throw new UsageError('this operation needs --reason "<why>"')
    const { baseUrl } = await connectCore(ctx.cwd, ctx.env)
    const { ticket } = await call(baseUrl, 'board.cause', {
      id: ctx.args[0] as string,
      cause,
      reason,
      ...(typeof question === 'string' ? { question } : {}),
      ...(Array.isArray(line) ? { lines: line } : {}),
      actor: actorOf(ctx.env),
    })
    ctx.out(`${ticket.id}: the cause of its last failure is ${ticket.named?.cause ?? cause}\n`)
    return EXIT.ok
  },
})
