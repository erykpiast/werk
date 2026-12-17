/** The source files the end-of-turn hook acts on. */
const SOURCE = /\.(?:[cm]?[jt]sx?|jsonc?)$/

export const isSourceFile = (path: string): boolean => SOURCE.test(path) && !path.split('/').includes('node_modules')

/** The paths that `git status --porcelain -z` lists. A rename lists its new path first, and the old path after it is skipped. */
export function parsePorcelain(text: string): string[] {
  const paths: string[] = []
  const entries = text.split('\0')
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i] as string
    if (entry.length < 4) continue
    paths.push(entry.slice(3))
    if (entry[0] === 'R' || entry[0] === 'C') i++
  }
  return paths
}

/** The source files whose content differs from the snapshot of the last run. A file the snapshot does not hold counts as changed. */
export function changedFiles(now: Record<string, string>, before: Record<string, string>): string[] {
  return Object.keys(now)
    .filter((path) => isSourceFile(path) && now[path] !== before[path])
    .sort()
}

export interface HookSteps {
  /** Check steps with an automatic fix: the script named fix, and each script named fix: and a word. */
  fix: string[]
  /** Fast checks that only report, as the package file lists them under hook.fast. */
  fast: string[]
}

/** The steps of the hook, read from the scripts of the project's package file. A listed check without a script is skipped. */
export function stepsFrom(pkg: { scripts?: Record<string, string>; hook?: { fast?: string[] } }): HookSteps {
  const scripts = pkg.scripts ?? {}
  return {
    fix: Object.keys(scripts)
      .filter((name) => name === 'fix' || name.startsWith('fix:'))
      .sort(),
    fast: (pkg.hook?.fast ?? []).filter((name) => name in scripts),
  }
}

export interface StepFailure {
  step: string
  output: string
}

/** The message that hands the remaining errors back to the agent. */
export function failureReason(failures: StepFailure[]): string {
  const parts = failures.map(({ step, output }) => `## ${step}\n${output.trim()}`)
  return `The end-of-turn checks found errors. Fix them: \n\n${parts.join('\n\n')}`
}
