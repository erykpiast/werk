import { basename, join } from 'node:path'
import { CoreLockedError, startCore } from '../core.ts'
import { createMap, findMapRoot } from '../mapfolder.ts'
import { portCandidates, wholeNumber } from '../net.ts'
import { CliError, EXIT, UsageError } from '../registry.ts'
import { registerVerb } from '../verbs.ts'

registerVerb({
  name: 'serve',
  summary: 'Serve the map, and create it in this folder when no map exists at or above it',
  usage: 'serve [--port <n>] [--quiet] [--idle-exit-ms <n>]',
  flags: { port: 'string', quiet: 'boolean', 'idle-exit-ms': 'string' },
  maxArgs: 0,
  async run(ctx) {
    const say = (text: string) => (ctx.flags.quiet ? undefined : ctx.out(`${text}\n`))
    const asked = (name: string) => {
      const value = ctx.flags[name]
      if (value === undefined) return undefined
      const n = wholeNumber(value)
      if (n === undefined) throw new UsageError(`--${name} needs a whole number`)
      return n
    }
    const port = asked('port')
    const idleExitMs = asked('idle-exit-ms')

    let root = findMapRoot(ctx.cwd)
    if (!root) {
      await createMap(ctx.cwd)
      root = findMapRoot(ctx.cwd) as string
      say(`created the map in ${join(root, '.werk')}`)
    }

    const ports = portCandidates({
      port,
      first: wholeNumber(ctx.env.WERK_PORT_FIRST),
      last: wholeNumber(ctx.env.WERK_PORT_LAST),
      start: Math.floor(Math.random() * 1e6),
    })
    let core: Awaited<ReturnType<typeof startCore>>
    try {
      core = await startCore({ root, ports, idleExitMs })
    } catch (error) {
      if (error instanceof CoreLockedError) throw new CliError(error.message)
      throw error
    }
    say(`werk serving ${basename(root)} at ${core.url}`)

    const stop = () => void core.stop()
    process.once('SIGINT', stop)
    process.once('SIGTERM', stop)
    await core.closed
    return EXIT.ok
  },
})
