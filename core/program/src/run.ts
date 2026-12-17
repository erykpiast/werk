import { parseArgs } from './args.ts'
import { WireError } from './wire-client.ts'
import { CliError, EXIT, UsageError, type VerbContext, type VerbRegistry } from './registry.ts'
import { formatVerbList } from './format.ts'

export interface CliIo {
  cwd: string
  env: Record<string, string | undefined>
  out(text: string): void
  err(text: string): void
}

/** Runs one call of the command line and returns its exit code. */
export async function runCli(argv: string[], registry: VerbRegistry, io: CliIo): Promise<number> {
  const [name, ...rest] = argv
  const list = () => formatVerbList(registry.list())
  if (name === undefined || name === '--help' || name === '-h') {
    io.out(list())
    return EXIT.ok
  }
  const verb = registry.get(name)
  if (!verb) {
    io.err(`werk: no verb ${name}\n${list()}`)
    return EXIT.usage
  }

  // A call that cannot be read is refused here, before any verb runs.
  const parsed = parseArgs(rest, verb.flags)
  const refuse = (problem: string) => {
    io.err(`werk: ${problem}\nusage: werk ${verb.usage}\n`)
    return EXIT.usage
  }
  if (!parsed.ok) return refuse(parsed.error)
  if (parsed.positional.length < (verb.minArgs ?? 0)) return refuse('missing argument')
  if (parsed.positional.length > (verb.maxArgs ?? 0)) return refuse(`unexpected argument ${parsed.positional[verb.maxArgs ?? 0]}`)

  const ctx: VerbContext = { args: parsed.positional, flags: parsed.flags, cwd: io.cwd, env: io.env, out: io.out, err: io.err }
  try {
    return await verb.run(ctx)
  } catch (error) {
    if (error instanceof UsageError) return refuse(error.message)
    if (error instanceof CliError || error instanceof WireError) {
      io.err(`werk: ${error.message}\n`)
      return EXIT.failed
    }
    throw error
  }
}
