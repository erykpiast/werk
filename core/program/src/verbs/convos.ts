import { connectCore } from '../connect.ts'
import { formatConvos } from '../format.ts'
import { EXIT } from '../registry.ts'
import { registerVerb } from '../verbs.ts'
import { call } from '../wire-client.ts'

registerVerb({
  name: 'convos',
  summary: 'List the conversations with their session, turn count and last activity',
  usage: 'convos',
  minArgs: 0,
  maxArgs: 0,
  async run(ctx) {
    const { baseUrl } = await connectCore(ctx.cwd, ctx.env)
    const { convos } = await call(baseUrl, 'chat.convos', {})
    ctx.out(formatConvos(convos))
    return EXIT.ok
  },
})
