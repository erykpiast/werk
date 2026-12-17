/** A `list` flag may be given more than once, and its value is every value given. */
export type FlagKind = 'string' | 'boolean' | 'list'
export type FlagSpec = Record<string, FlagKind>
export type FlagValues = Record<string, string | boolean | string[]>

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
      continue
    }
    let value = arg.slice(eq + 1)
    if (eq === -1) {
      const next = argv[i + 1]
      if (next === undefined) return { ok: false, error: `flag --${name} needs a value` }
      value = next
      i++
    }
    const before = flags[name]
    flags[name] = kind === 'list' ? [...(Array.isArray(before) ? before : []), value] : value
  }
  return { ok: true, positional, flags }
}
