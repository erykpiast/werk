import { connectCore } from '../connect.ts'
import { formatRemoved } from '../format.ts'
import { EXIT } from '../registry.ts'
import { registerVerb } from '../verbs.ts'
import { call } from '../wire-client.ts'

registerVerb({
  name: 'removed',
  summary: 'List what is out of the map, one line per removal',
  usage: 'removed',
  minArgs: 0,
  maxArgs: 0,
  async run(ctx) {
    const { baseUrl } = await connectCore(ctx.cwd, ctx.env)
    const { removals } = await call(baseUrl, 'map.removed', {})
    ctx.out(formatRemoved(removals))
    return EXIT.ok
  },
})
