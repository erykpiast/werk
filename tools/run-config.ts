export const DEFAULT_TEST_LIMIT_MS = 15000
export const TEST_WORKERS = 4

/** The `bun test` arguments of the unit run: four workers, a per-test limit, and the files the caller named. */
export function unitTestArgs(files: string[], env: Record<string, string | undefined>): string[] {
  const asked = Number(env.WERK_TEST_TIMEOUT_MS)
  const limit = Number.isFinite(asked) && asked > 0 ? asked : DEFAULT_TEST_LIMIT_MS
  return ['test', `--parallel=${TEST_WORKERS}`, `--timeout=${limit}`, ...files]
}

/** The folder where the binder writes the tests of held-out steps. It exists only in the temporary checkout where the binder works (#how-test-heldout-folder). */
export const BINDER_FOLDER = 'held-out'
/** The folder of the product's own browser tests. */
export const SPEC_FOLDER = 'e2e'

/** The files that the browser run loads: the suffix of its own, in the product's folder and, when it exists, in the binder's folder (#how-test-e2e-name). */
export function browserTestMatch(binderFolderExists: boolean): string[] {
  return [`${SPEC_FOLDER}/**/*.e2e.ts`, ...(binderFolderExists ? [`${BINDER_FOLDER}/**/*.e2e.ts`] : [])]
}
