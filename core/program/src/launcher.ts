import { REAL_MAP_SETTING } from '@werk/build'

/** A word quoted for a POSIX shell. */
const quote = (word: string) => `'${word.replaceAll("'", `'\\''`)}'`

/**
 * The text of the launcher named werk. It runs the program that the server runs: from a source checkout, the runtime
 * on the checkout's own entry file, so each call uses the current code; from an install, the installed program (#agents-launcher).
 */
export function launcherScript(program: string, entry: string | undefined, scratch?: Record<string, string>): string {
  const command = entry === undefined ? [program] : [program, entry]
  // A launcher of a builder points the project's settings at the builder's scratch map, unless the call names the real map on purpose (#pipe-agent-scratch-write).
  const exports = scratch
    ? `if [ -z "$${REAL_MAP_SETTING}" ]; then\n  export ${Object.entries(scratch)
        .map(([name, value]) => `${name}=${quote(value)}`)
        .join(' ')}\nfi\n`
    : ''
  return `#!/bin/sh\n${exports}exec ${command.map(quote).join(' ')} "$@"\n`
}

/** Whether the running program is the Bun runtime on a source checkout, not an installed executable. */
export const runsFromSource = (program: string): boolean => /(^|\/)bun[^/]*$/.test(program)

/** The environment of an agent: the given one, with the launcher's folder first on the program search list. */
export function agentEnv(base: Record<string, string | undefined>, launcherDir: string): Record<string, string> {
  const env: Record<string, string> = {}
  for (const [name, value] of Object.entries(base)) if (value !== undefined) env[name] = value
  const rest = (env.PATH ?? '').split(':').filter((part) => part !== '' && part !== launcherDir)
  env.PATH = [launcherDir, ...rest].join(':')
  return env
}
