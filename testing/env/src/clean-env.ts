/** The start of the names of every setting the test run removes: werk's, the agent's and its account's, and git's. */
export const REMOVED_PREFIXES = ['WERK_', 'CLAUDE', 'ANTHROPIC_', 'GIT_'] as const

export interface CleanOptions {
  /** A fresh, empty home folder, so no tool reads the person's own configuration. */
  home: string
  /** The folder that holds the fake agent. It goes first in the program search list. */
  agentDir: string
  /** Settings that survive the removal, such as the port range that every test server takes its port from. */
  keep?: string[]
}

/** The environment every process of a test run starts with. */
export function cleanEnv(env: Record<string, string | undefined>, options: CleanOptions): Record<string, string> {
  const keep = new Set(options.keep ?? [])
  const clean: Record<string, string> = {}
  for (const [name, value] of Object.entries(env)) {
    if (value === undefined) continue
    if (!keep.has(name) && REMOVED_PREFIXES.some((prefix) => name.startsWith(prefix))) continue
    clean[name] = value
  }
  clean.HOME = options.home
  const rest = (env.PATH ?? '').split(':').filter((part) => part !== '' && part !== options.agentDir)
  clean.PATH = [options.agentDir, ...rest].join(':')
  return clean
}

/** Whether the fake agent is first in the program search list, which is the mark of a cleaned run. */
export function isCleanRun(env: Record<string, string | undefined>, agentDir: string): boolean {
  return (env.PATH ?? '').split(':')[0] === agentDir
}
