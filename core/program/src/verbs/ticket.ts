import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from '../args.ts'
import { formatSubverbList } from '../format.ts'
import { argumentProblem, EXIT, UsageError } from '../registry.ts'
import { subverbRegistry } from '../ticket-subverbs.ts'
import { registerVerb } from '../verbs.ts'

/** Imports every module in the ticket folder, so each subverb registers itself. A test file is not a subverb module. */
const dir = join(import.meta.dir, 'ticket')
await Promise.all(
  readdirSync(dir)
    .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
    .map((file) => import(join(dir, file))),
)

registerVerb({
  name: 'ticket',
  summary: 'Work with the tickets of the board',
  get usage() {
    return `ticket <${subverbRegistry
      .list()
      .map((sub) => sub.name)
      .join('|')}>`
  },
  rawArgs: true,
  async run(ctx) {
    const [name, ...rest] = ctx.args
    if (name === undefined || name === '--help' || name === '-h') {
      ctx.out(formatSubverbList(subverbRegistry.list()))
      return EXIT.ok
    }
    const sub = subverbRegistry.get(name)
    if (!sub) throw new UsageError(`no ticket operation ${name}`)
    const parsed = parseArgs(rest, sub.flags)
    if (!parsed.ok) throw new UsageError(`${parsed.error}\nusage: werk ticket ${sub.usage}`)
    const problem = argumentProblem(sub, parsed.positional)
    if (problem) throw new UsageError(`${problem}\nusage: werk ticket ${sub.usage}`)
    return sub.run({ ...ctx, args: parsed.positional, flags: parsed.flags })
  },
})
