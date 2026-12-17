import { formatVerbList } from '../format.ts'
import { EXIT } from '../registry.ts'
import { registerVerb, verbRegistry } from '../verbs.ts'

registerVerb({
  name: 'help',
  summary: 'List every verb',
  usage: 'help',
  async run(ctx) {
    ctx.out(formatVerbList(verbRegistry.list()))
    return EXIT.ok
  },
})
