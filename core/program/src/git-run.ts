import { GIT_PAUSES_MS, isTransientSpawn, isTransientText } from '@werk/build'

/** What one run of git leaves: its exit code, its output as bytes and its error text. */
export interface GitOutcome {
  code: number
  bytes: Uint8Array
  err: string
  /** The call could not start or met a lock, on every try: its failure says nothing about the repository (#build-git-transient). */
  transient: boolean
}

/** The two things that the runner does to the machine, apart so that a test can stand in for them. */
export interface GitDeps {
  spawn(cwd: string, args: string[], env: Record<string, string>): { code: number; bytes: Uint8Array; err: string }
  sleep(ms: number): void
}

const realDeps: GitDeps = {
  spawn(cwd, args, env) {
    const result = Bun.spawnSync(['git', ...args], { cwd, env, stdout: 'pipe', stderr: 'pipe', stdin: 'ignore' })
    return { code: result.exitCode, bytes: result.stdout, err: result.stderr.toString().trim() }
  },
  sleep: (ms) => Bun.sleepSync(ms),
}

/** The caller's environment without any git setting, so a repository variable cannot point git elsewhere. */
export function gitEnv(env: Record<string, string | undefined> = process.env): Record<string, string> {
  return Object.fromEntries(Object.entries(env).filter((entry): entry is [string, string] => !entry[0].startsWith('GIT_') && entry[1] !== undefined))
}

/**
 * The one way that werk runs git (#build-git-transient). A call that could not start for lack of processes, files or memory, or that met a lock, is tried
 * again up to four times over about 12 seconds. Every call is synchronous, so the worktree changes of one process run one at a time and never overlap.
 */
export function runGit(cwd: string, args: string[], deps: GitDeps = realDeps, env: Record<string, string> = gitEnv()): GitOutcome {
  for (let attempt = 0; ; attempt++) {
    let outcome: GitOutcome
    try {
      const result = deps.spawn(cwd, args, env)
      outcome = { ...result, transient: result.code !== 0 && isTransientText(result.err) }
    } catch (error) {
      if (!isTransientSpawn(error)) throw error
      outcome = { code: -1, bytes: new Uint8Array(), err: (error as Error).message, transient: true }
    }
    const pause = GIT_PAUSES_MS[attempt]
    if (!outcome.transient || pause === undefined) return outcome
    deps.sleep(pause)
  }
}
