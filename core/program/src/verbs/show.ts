import { call } from '../wire-client.ts'
import { connectCore } from '../connect.ts'
import { formatCard, formatWarnings } from '../format.ts'
import { EXIT } from '../registry.ts'
import { registerVerb } from '../verbs.ts'

registerVerb({
  name: 'show',
  summary: 'Print one card',
  usage: 'show <id>',
  minArgs: 1,
  maxArgs: 1,
  async run(ctx) {
    const { baseUrl } = await connectCore(ctx.cwd, ctx.env)
    const { card, links, warnings, waitsOn, marks } = await call(baseUrl, 'map.show', { id: ctx.args[0] as string })
    ctx.out(formatWarnings(warnings) + formatCard(card, links, waitsOn, marks))
    return EXIT.ok
  },
})
