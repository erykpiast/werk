export const DEFAULT_TEST_LIMIT_MS = 15000
export const TEST_WORKERS = 4

/** The `bun test` arguments of the unit run: four workers, a per-test limit, and the files the caller named. */
export function unitTestArgs(files: string[], env: Record<string, string | undefined>): string[] {
  const asked = Number(env.WERK_TEST_TIMEOUT_MS)
  const limit = Number.isFinite(asked) && asked > 0 ? asked : DEFAULT_TEST_LIMIT_MS
  return ['test', `--parallel=${TEST_WORKERS}`, `--timeout=${limit}`, ...files]
}
