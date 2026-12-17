import { connectCore } from '../connect.ts'
import { formatInbox } from '../format.ts'
import { EXIT, UsageError } from '../registry.ts'
import { registerVerb } from '../verbs.ts'
import { call } from '../wire-client.ts'

/** A flag that holds a whole number from 1, or undefined when the call left it out. */
function whole(value: string | boolean | string[] | undefined, name: string): number | undefined {
  if (value === undefined) return undefined
  const number = Number(value)
  if (typeof value !== 'string' || !Number.isInteger(number) || number < 1) throw new UsageError(`--${name} is a whole number from 1`)
  return number
}

registerVerb({
  name: 'inbox',
  summary: 'Print the notes of every thread, oldest first, with their card and log position',
  usage: 'inbox [--since <seq>] [-n 20]',
  flags: { since: 'string', n: 'string' },
  minArgs: 0,
  maxArgs: 0,
  async run(ctx) {
    const { baseUrl } = await connectCore(ctx.cwd, ctx.env)
    const { notes } = await call(baseUrl, 'map.inbox', { since: whole(ctx.flags.since, 'since'), count: whole(ctx.flags.n, 'n') })
    ctx.out(formatInbox(notes))
    return EXIT.ok
  },
})
