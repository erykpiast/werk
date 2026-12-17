import { appendFileSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { leavesRecord, recordLine, testRunRecord } from './test-record-lib.ts'

/** The log of unit test runs on a checkout. It is not committed. */
export const RUNS_FILE = '.test-runs.jsonl'

/**
 * Appends the record of one unit test run, read from the runner's JUnit report, to the log of runs in the checkout's folder (#ms-test-runs). A folder whose `.git`
 * is a file is a worktree: the checks of a build run there, and they leave no record. Returns whether a record was written.
 */
export function recordRun(folder: string, reportPath: string, endedAt: Date): boolean {
  const git = statSync(join(folder, '.git'), { throwIfNoEntry: false })
  if (!leavesRecord(git?.isDirectory() ?? false)) return false
  appendFileSync(join(folder, RUNS_FILE), recordLine(testRunRecord(readFileSync(reportPath, 'utf8'), endedAt)))
  return true
}
