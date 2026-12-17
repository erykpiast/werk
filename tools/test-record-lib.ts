/** One failed test of a unit test run, and whether the runner ended it on its time limit or its message names one (#ms-test-runs). */
export interface FailedTest {
  name: string
  file: string
  timeout: boolean
}

/** What one run of the unit test command leaves: when it ended, how many tests ran, which failed and which of those were timeouts. */
export interface TestRunRecord {
  endedAt: string
  ran: number
  failed: FailedTest[]
  timeouts: number
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

const decode = (text: string): string =>
  text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name.startsWith('#x')) return String.fromCodePoint(Number.parseInt(name.slice(2), 16))
    if (name.startsWith('#')) return String.fromCodePoint(Number(name.slice(1)))
    return ENTITIES[name.toLowerCase()] ?? whole
  })

const attribute = (tag: string, name: string): string => {
  const match = new RegExp(`\\s${name}="([^"]*)"`).exec(tag)
  return match ? decode(match[1] as string) : ''
}

/** A failure is a timeout when the runner named a timeout as its type, or its message names a time limit. */
const TIMEOUT = /timeout|timed out|time limit/i

/** Reads the test cases of the runner's JUnit report: skipped ones did not run, and one with a failure element failed. */
export function parseJunit(xml: string): { ran: number; failed: FailedTest[] } {
  let ran = 0
  const failed: FailedTest[] = []
  for (const match of xml.matchAll(/<testcase\b([^>]*?)(\/>|>([\s\S]*?)<\/testcase>)/g)) {
    const tag = match[1] as string
    const body = match[3] ?? ''
    if (/<skipped\b/.test(body)) continue
    ran++
    const failure = /<(failure|error)\b([^>]*)/.exec(body)
    if (!failure) continue
    const detail = failure[2] as string
    failed.push({
      name: attribute(tag, 'name'),
      file: attribute(tag, 'file'),
      timeout: TIMEOUT.test(attribute(detail, 'type')) || TIMEOUT.test(attribute(detail, 'message')),
    })
  }
  return { ran, failed }
}

/** The record of a run: the report, and the time it ended. */
export function testRunRecord(xml: string, endedAt: Date): TestRunRecord {
  const { ran, failed } = parseJunit(xml)
  return { endedAt: endedAt.toISOString(), ran, failed, timeouts: failed.filter((test) => test.timeout).length }
}

/**
 * Whether a run leaves a record. The measure counts the runs on one machine's checkout, so the checks of a build, which run in a worktree of their own, leave none.
 * A worktree's `.git` is a file, and a checkout's is a folder.
 */
export const leavesRecord = (gitEntryIsFolder: boolean): boolean => gitEntryIsFolder

/** The line that a record adds to the log of runs: one JSON object. */
export const recordLine = (record: TestRunRecord): string => `${JSON.stringify(record)}\n`
