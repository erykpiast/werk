import { basename, join } from 'node:path'
import { CoreLockedError, startCore } from '../core.ts'
import { probeOptions } from '../connection.ts'
import { isAlive } from '../lock.ts'
import { createMap, findMapRoot } from '../mapfolder.ts'
import { portCandidates, wholeNumber } from '../net.ts'
import { CliError, EXIT, UsageError } from '../registry.ts'
import { registerVerb } from '../verbs.ts'

/** The child that serve starts carries the process id of its parent in this setting, so it never starts a child of its own. */
const PARENT_MARKER = 'WERK_SERVE_PARENT'
const PARENT_CHECK_MS = 500

interface Serving {
  stop(): void
  /** A stop signal that came before a core was live: the core stops as soon as it is. */
  stopAsked: boolean
  signals: boolean
  watching: boolean
}
/** Kept on the global object: a hot reload runs the verb again and must not stack a second set of handlers. */
const serving = (): Serving => {
  const g = globalThis as { __werkServing?: Serving }
  g.__werkServing ??= { stop() {}, stopAsked: false, signals: false, watching: false }
  return g.__werkServing
}

/** Runs this same call again under hot reload, passes the stop signals to it, and returns its exit code (#how-runtime-serve-child). */
async function runUnderHotReload(env: Record<string, string | undefined>): Promise<number> {
  const childEnv = Object.fromEntries(Object.entries(env).filter((entry): entry is [string, string] => entry[1] !== undefined))
  childEnv[PARENT_MARKER] = String(process.pid)
  const child = Bun.spawn([process.execPath, '--hot', process.argv[1] as string, ...process.argv.slice(2)], {
    env: childEnv,
    stdin: 'ignore',
    stdout: 'inherit',
    stderr: 'inherit',
  })
  const pass = (signal: NodeJS.Signals) => () => child.kill(signal)
  process.on('SIGINT', pass('SIGINT'))
  process.on('SIGTERM', pass('SIGTERM'))
  return (await child.exited) ?? EXIT.failed
}

registerVerb({
  name: 'serve',
  summary: 'Serve the map, and create it in this folder when no map exists at or above it',
  usage: 'serve [--port <n>] [--allow <tools>] [--fresh] [--quiet] [--idle-exit-ms <n>]',
  // The allow flag narrows the tools of the chat's agent. The fresh flag starts the conversation on a new session. No flag sets the permission mode.
  flags: { port: 'string', allow: 'string', fresh: 'boolean', quiet: 'boolean', 'idle-exit-ms': 'string' },
  maxArgs: 0,
  async run(ctx) {
    const parent = wholeNumber(ctx.env[PARENT_MARKER])
    // A person who starts the verb under hot reload by hand, and the compiled executable, serve in their own process.
    if (parent === undefined && !process.execArgv.includes('--hot') && basename(process.execPath).startsWith('bun')) {
      return runUnderHotReload(ctx.env)
    }

    const say = (text: string) => (ctx.flags.quiet ? undefined : ctx.out(`${text}\n`))
    const asked = (name: string) => {
      const value = ctx.flags[name]
      if (value === undefined) return undefined
      const n = wholeNumber(value)
      if (n === undefined) throw new UsageError(`--${name} needs a whole number`)
      return n
    }
    // The handlers come before the core starts, so a signal that arrives while it starts stops it and never kills the process with the default action.
    const live = serving()
    if (!live.signals) {
      live.signals = true
      live.stop = () => {
        live.stopAsked = true
      }
      const stopAll = () => live.stop()
      process.on('SIGINT', stopAll)
      process.on('SIGTERM', stopAll)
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
      const allow =
        typeof ctx.flags.allow === 'string'
          ? ctx.flags.allow
              .split(',')
              .map((tool) => tool.trim())
              .filter(Boolean)
          : undefined
      core = await startCore({
        root,
        ports,
        idleExitMs,
        lockWaitMs: wholeNumber(ctx.env.WERK_LOCK_WAIT_MS),
        chat: { allow, fresh: ctx.flags.fresh === true },
        dev: ctx.env.WERK_DEV === '1',
        probe: probeOptions(ctx.env),
      })
    } catch (error) {
      if (error instanceof CoreLockedError) throw new CliError(error.message)
      throw error
    }
    // The handlers are set once per process: a hot reload runs this verb again and only points them at the live core.
    live.stop = () => void core.stop()
    if (live.stopAsked) live.stop()
    say(`werk serving ${basename(root)} at ${core.url}`)
    if (parent !== undefined && !live.watching) {
      live.watching = true
      const watch = setInterval(() => {
        if (isAlive(parent) && process.ppid === parent) return
        clearInterval(watch)
        live.stop()
        setTimeout(() => process.exit(0), 300).unref()
      }, PARENT_CHECK_MS)
    }
    await core.closed
    return EXIT.ok
  },
})
