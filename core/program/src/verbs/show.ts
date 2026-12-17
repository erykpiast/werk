import { call } from '../wire-client.ts'
import { connectCore } from '../connect.ts'
import { formatCard, formatWarnings } from '../format.ts'
import { EXIT } from '../registry.ts'
import { registerVerb } from '../verbs.ts'

registerVerb({
  name: 'show',
  summary: 'Print one card with its links and proof; with no id, the first top card',
  usage: 'show [<id>]',
  minArgs: 0,
  maxArgs: 1,
  async run(ctx) {
    const { baseUrl } = await connectCore(ctx.cwd, ctx.env)
    const { card, links, warnings, waitsOn, marks, proof, rollup } = await call(
      baseUrl,
      'map.show',
      ctx.args[0] === undefined ? {} : { id: ctx.args[0] },
    )
    ctx.out(formatWarnings(warnings) + formatCard(card, links, waitsOn, marks, proof, rollup))
    return EXIT.ok
  },
})
