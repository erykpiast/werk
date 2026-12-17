import { connectCore } from '../connect.ts'
import { formatWarnings, formatWork } from '../format.ts'
import { EXIT } from '../registry.ts'
import { registerVerb } from '../verbs.ts'
import { call } from '../wire-client.ts'

registerVerb({
  name: 'find',
  summary: 'List the open and proto cards of a subtree that carry no mark, breadth first; with no id, of each tree',
  usage: 'find [<id>]',
  minArgs: 0,
  maxArgs: 1,
  async run(ctx) {
    const { baseUrl } = await connectCore(ctx.cwd, ctx.env)
    const { cards, warnings } = await call(baseUrl, 'map.find', ctx.args[0] === undefined ? {} : { id: ctx.args[0] })
    ctx.out(formatWarnings(warnings) + formatWork(cards))
    return EXIT.ok
  },
})
