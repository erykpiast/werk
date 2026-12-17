import { resolve } from 'node:path'
import { actorOf } from '../board-cli.ts'
import { connectCore } from '../connect.ts'
import { EXIT } from '../registry.ts'
import { call } from '../wire-client.ts'
import { registerVerb } from '../verbs.ts'

registerVerb({
  name: 'target',
  summary: "Set or print the project's target repository",
  usage: 'target [<path>]',
  maxArgs: 1,
  async run(ctx) {
    const { baseUrl } = await connectCore(ctx.cwd, ctx.env)
    const path = ctx.args[0]
    if (path === undefined) {
      const { target } = await call(baseUrl, 'board.target', {})
      ctx.out(target ? `${target}\n` : 'no target: run `werk target <path>` to set one\n')
      return EXIT.ok
    }
    const { target } = await call(baseUrl, 'board.set-target', { path: resolve(ctx.cwd, path), actor: actorOf(ctx.env) })
    ctx.out(`target is ${target}\n`)
    return EXIT.ok
  },
})
