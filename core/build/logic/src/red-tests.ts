/** How long one base result serves every build on the same commit (#build-baseline). */
export const BASE_TTL_MS = 10 * 60 * 1000
/** How long the red tests of another build count as the same red tests (#build-failure-record). */
export const ELSEWHERE_MS = 60 * 60 * 1000

// biome-ignore lint/suspicious/noControlCharactersInRegex: the escape that starts a colour code
const COLOUR = /\u001b\[[0-9;]*m/g
const BUN_FAIL = /^\(fail\) (.+?)(?: \[[\d.]+m?s\])?$/
const PLAYWRIGHT_FAIL = /^\s+\d+\) (.+)$/

/** The names of the tests that a check's output says failed, once each and sorted. A check that names no test gives an empty list (#build-baseline). */
export function redTests(output: string): string[] {
  const names = new Set<string>()
  for (const raw of output.replace(COLOUR, '').split('\n')) {
    const line = raw.trimEnd()
    const found = BUN_FAIL.exec(line) ?? PLAYWRIGHT_FAIL.exec(line)
    if (found?.[1]) names.add(found[1].trim())
  }
  return [...names].sort()
}

/** Whether every red test of the candidate is red on the base commit too. A candidate with no named red test is not compared. */
export const maskedByBase = (candidate: string[], base: string[]): boolean => {
  const red = new Set(base)
  return candidate.length > 0 && candidate.every((name) => red.has(name))
}

/** Whether a base result taken at `at` still serves a build at `now`. */
export const baseFresh = (at: number, now: number): boolean => now >= at && now - at < BASE_TTL_MS

/** The id of one red test of a check, as a fingerprint and a failure record hold it. */
export const testId = (check: string, name: string): string => `test:${check}:${name}`

/** Whether the red tests of this pass were red in another ticket's build within the hour: every test id is among that build's red ids. */
export function sameElsewhere(ids: string[], others: { at: string; ids: string[] }[], now: number): boolean {
  const mine = ids.filter((id) => id.startsWith('test:'))
  if (mine.length === 0) return false
  return others.some((other) => {
    const at = Date.parse(other.at)
    if (Number.isNaN(at) || now < at || now - at >= ELSEWHERE_MS) return false
    const theirs = new Set(other.ids)
    return mine.every((id) => theirs.has(id))
  })
}
