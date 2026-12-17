export type FlagKind = 'string' | 'boolean'
export type FlagSpec = Record<string, FlagKind>
export type FlagValues = Record<string, string | boolean>

export type ParsedArgs = { ok: true; positional: string[]; flags: FlagValues } | { ok: false; error: string }

/** Reads `--name value`, `--name=value` and `--name` for the flags a verb declares. Anything else starting with `--` is refused. */
export function parseArgs(argv: string[], spec: FlagSpec = {}): ParsedArgs {
  const positional: string[] = []
  const flags: FlagValues = {}
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] as string
    if (arg === '--') {
      positional.push(...argv.slice(i + 1))
      break
    }
    // A one-letter flag that the verb declares also reads with one dash, as in `-n 20`.
    const short = arg.length === 2 && arg[0] === '-' && spec[arg[1] as string] !== undefined
    if (!arg.startsWith('--') && !short) {
      positional.push(arg)
      continue
    }
    const eq = arg.indexOf('=')
    const name = short ? arg.slice(1) : arg.slice(2, eq === -1 ? undefined : eq)
    const kind = spec[name]
    if (!kind) return { ok: false, error: `unknown flag --${name}` }
    if (kind === 'boolean') {
      if (eq !== -1) return { ok: false, error: `flag --${name} takes no value` }
      flags[name] = true
    } else if (eq !== -1) flags[name] = arg.slice(eq + 1)
    else {
      const value = argv[i + 1]
      if (value === undefined) return { ok: false, error: `flag --${name} needs a value` }
      flags[name] = value
      i++
    }
  }
  return { ok: true, positional, flags }
}
