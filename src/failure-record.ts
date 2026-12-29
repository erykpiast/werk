/**
 * The failure record: what a red pass says about the ticket, read from program facts. See
 * #build-failure-record and #build-router.
 *
 * Runs 2 to 5 had one retry loop and one classifier, the builder's own CAUSE line. Environment,
 * judge and bookkeeping faults went to a builder that could not fix them, and 57 of 112 passes
 * in capped builds ran on a tree identical to the pass before. A record names a class from
 * facts the program measured — an exit code, an error pattern, the result on the base commit, the
 * same test red in another ticket's build, the tree hash — and the router acts on the class.
 * The builder's named cause is a hint in the record, never a fact.
 *
 * Pure: every fact comes in as data.
 */
import { createHash } from 'node:crypto'
import type { Failure, NamedCause } from './build-prompt.ts'
import type { CheckResult, RedCheck } from './loop-prompt.ts'

/**
 * - `offline`: a model session ended on a connection error, a provider outage or overload, or
 *   went silent while the connection was down (#build-offline). Free, and outside the ceiling of
 *   free passes, because no model step starts while the connection is down. Matched first.
 * - `code`: the ticket's code is wrong, as far as the facts show. The only class a builder can
 *   fix, and the only one charged against the ticket's budget, with `judge`.
 * - `judge`: the grader or a reviewer found a gap in a diff that passed its checks.
 * - `infra`: a check or a session could not judge the code: a timeout, a missing tool, a dead
 *   or silent session, a git failure.
 * - `env`: the machine, not the code: an error pattern of an exhausted machine, or the same tests
 *   red in other tickets' builds within the hour.
 * - `inherited`: every red test is red on the base commit too, under the same load.
 * - `conflict`: the main line's tip clashed with the ticket's branch, or every held-out step that
 *   failed the pass passed on the ticket's last candidate before the main line's tip merged in
 *   (#build-heldout-main-clash).
 * - `judge-defect`: a judge answered in no readable form.
 * - `person-gap`: the grader says only a decision can close a gap. The arbiter makes it.
 * - `looping`: the progress classifier stopped a session that repeated itself. Charged: it is
 *   how the builder worked.
 */
export type FailureClass =
  | 'offline'
  | 'code'
  | 'judge'
  | 'infra'
  | 'env'
  | 'inherited'
  | 'conflict'
  | 'judge-defect'
  | 'person-gap'
  | 'looping'

const CHARGED: ReadonlySet<FailureClass> = new Set(['code', 'judge', 'looping'])
export const isCharged = (c: FailureClass) => CHARGED.has(c)

export type FailureFacts = {
  failure: Failure
  /** The git tree of the pass's commit: the same tree twice means the pass changed nothing. */
  tree?: string
  /** The red check could not judge the code, and why (a timeout, exit 126 or 127). */
  checkInfra?: string
  /** The whole output of the red check. */
  output?: string
  /** The red tests of the red check, as its output names them. */
  redTests?: string[]
  /** The red tests of the same check on the base commit, when it ran there. */
  baseRedTests?: string[]
  /** The red tests of this check that were red in another ticket's build within the hour. */
  recurring?: string[]
  /** The cause the builder named for this failure, if any. A hint only. */
  named?: { cause: NamedCause; why: string }
  /** #build-heldout-main-clash: set only when the held-out steps failed the pass and the main
   *  line's tip merged in since the ticket's last candidate. `red`: the steps that failed this
   *  pass. `greenBefore`: the steps that passed on that last candidate. */
  stepClash?: { red: string[]; greenBefore: string[] }
}

/** One held-out step's row in a pass record, as the ticket's own steps gate writes it. */
export type StepRow = { id: string; result: string; flaky?: boolean; out?: string }

/** The rows of a pass record's held-out steps; none when the record holds no list. */
export const stepRows = (rec: Record<string, unknown>): StepRow[] => (Array.isArray(rec.ownSteps) ? (rec.ownSteps as StepRow[]) : [])

/** The steps that failed the pass: red, and still in the gate. A step red a second time goes to
 *  the judge and leaves the gate (#val-heldout-own-leaves). */
export const redSteps = (rows: StepRow[]): string[] => rows.filter((r) => r.result === 'fail' && !r.out).map((r) => r.id)

/** The steps that passed, a step green only on its rerun included (#val-heldout-own-rerun). */
export const greenSteps = (rows: StepRow[]): string[] => rows.filter((r) => r.result === 'pass').map((r) => r.id)

export type FailureRecord = {
  class: FailureClass
  charged: boolean
  /** Equal for two passes that ended on the same tree with the same red ids: no progress. */
  fingerprint: string
  /** The facts behind the class, in words, for the pass record and the digest. */
  why: string
  redTests?: string[]
  /** Red tests the pass does not answer for: red on the base commit too. */
  masked?: string[]
  hint?: { cause: NamedCause; why: string }
}

/** Error text of a machine that is out of processes, memory, disk or ports. */
const ENV_PATTERNS: Array<[RegExp, string]> = [
  [/\bEAGAIN\b|resource temporarily unavailable/i, 'the machine could not start a process (EAGAIN)'],
  [/\bENOMEM\b|out of memory|cannot allocate memory/i, 'the machine ran out of memory'],
  [/\bENOSPC\b|no space left on device/i, 'the disk is full'],
  [/\bEMFILE\b|too many open files/i, 'the machine ran out of file handles'],
  [/\bEADDRINUSE\b|address already in use/i, 'a port the check needs was taken'],
]

/** The environment error the output names, in words, if any. */
export function envSignature(output: string | undefined): string | undefined {
  if (!output) return undefined
  return ENV_PATTERNS.find(([p]) => p.test(output))?.[1]
}

/** The names of the red tests in a test runner's output: bun and jest/vitest marks, playwright
 *  list lines, go and pytest failures. Sorted, each once. Empty when no runner mark is found. */
export function redTestsIn(output: string): string[] {
  const found = new Set<string>()
  for (const line of output.split('\n')) {
    const name = redTestOf(line)
    if (name) found.add(name)
  }
  return [...found].sort()
}

/** Every red check of `checks`, as the next builder reads it (#build-stateless). */
export function redChecksOf(checks: CheckResult[]): RedCheck[] {
  return checks
    .filter((c) => !c.ok)
    .map((c) => ({
      cmd: c.cmd,
      code: c.code,
      tail: c.tail,
      ...(c.limit && c.infra ? { killed: c.infra } : {}),
      tests: redTestsIn(c.output ?? ''),
      ...(c.file ? { file: c.file } : {}),
    }))
}

/** The failure of a pass with a red check. The first red one names the gate and the class; the
 *  message to the next pass lists them all. */
export function checkFailure(checks: CheckResult[]): Failure {
  const first = checks.find((c) => !c.ok)!
  return { kind: 'check', cmd: first.cmd, code: first.code, tail: first.tail, checks: redChecksOf(checks) }
}

/** The red test one line of a runner's output marks, if any. */
function redTestOf(line: string): string | undefined {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: the pattern strips ANSI colour codes, which start with the ESC character
  const l = line.replace(/\x1b\[[0-9;]*m/g, '').trim()
  const m =
    l.match(/^\(fail\)\s+(.+?)(?:\s+\[[\d.]+m?s\])?$/) ?? // bun
    l.match(/^[✕×✗]\s+(.+?)(?:\s+\(\d+(?:\.\d+)?\s*m?s\))?$/) ?? // jest, vitest
    l.match(/^[✘]\s+\d+\s+(.+?)(?:\s+\(\d+(?:\.\d+)?m?s\))?$/) ?? // playwright list
    l.match(/^--- FAIL: (\S+)/) ?? // go
    l.match(/^FAILED (\S+)/) // pytest
  return m?.[1].trim()
}

/** The lines of a runner's output that show why its tests are red: each red test's mark with the
 *  `before` lines above it, where bun prints the error, and `...` where lines were left out.
 *  Undefined when no line marks a red test, so the caller can fall back to the end. */
export function failureLines(output: string, before = 15): string | undefined {
  const lines = output.split('\n')
  const keep = new Set<number>()
  lines.forEach((line, i) => {
    if (redTestOf(line)) for (let j = Math.max(0, i - before); j <= i; j++) keep.add(j)
  })
  if (!keep.size) return undefined
  const out: string[] = []
  for (let i = 0; i < lines.length; i++) {
    if (keep.has(i)) out.push(lines[i])
    else if (keep.has(i + 1) && out.length) out.push('...')
  }
  return out.join('\n')
}

/** The ids that make two failures the same: the red tests, the failing check, the judge lines. */
function redIds(f: Failure, redTests: string[]): string[] {
  const all = [f, ...(f.also ?? [])]
  return all
    .flatMap((x): string[] => {
      switch (x.kind) {
        case 'check':
          return redTests.length ? redTests.map((t) => `test:${t}`) : [`check:${x.cmd}`]
        case 'grade':
          return x.lines.map((l) => `grade:${l.card}`)
        case 'review':
          return x.findings.map((r) => `review:${r.area}:${r.file ?? ''}`)
        case 'merge':
          return [`merge:${x.cmd}`]
        case 'step':
          return [`step:${x.step}`]
        default:
          return [x.kind]
      }
    })
    .sort()
}

export function fingerprintOf(tree: string | undefined, f: Failure, redTests: string[] = []): string {
  return createHash('sha1')
    .update(`${tree ?? '?'}\n${redIds(f, redTests).join('\n')}`)
    .digest('hex')
    .slice(0, 12)
}

/** The record of one red pass. The first rule that fits names the class. */
export function classify(facts: FailureFacts): FailureRecord {
  const f = facts.failure
  const red = facts.redTests ?? []
  const base = {
    fingerprint: fingerprintOf(facts.tree, f, red),
    ...(red.length ? { redTests: red } : {}),
    ...(facts.named ? { hint: facts.named } : {}),
  }
  const make = (c: FailureClass, why: string, extra: Partial<FailureRecord> = {}): FailureRecord => ({
    class: c,
    charged: isCharged(c),
    why,
    ...base,
    ...extra,
  })
  switch (f.kind) {
    case 'offline':
      return make('offline', `the connection to the model provider was down: ${f.detail}`)
    case 'silence':
      return make('infra', `the session went silent: ${f.detail}`)
    case 'died':
      return make('infra', `the build process died: ${f.detail}`)
    case 'looping':
      return make('looping', `the session repeated itself: ${f.reason}`)
    // #build-overseer-loop: a builder session that ends at the cap counts against the cap, as a
    // looping one does: no healthy verdict kept it going.
    case 'timeout':
      return make('looping', `the session reached its wall-clock cap: ${f.detail}`)
    case 'merge':
      return f.conflict
        ? make('conflict', `the main line's tip clashed with the branch: ${f.cmd}`)
        : make('code', `red on the main line plus the ticket: ${f.cmd}`)
    case 'step':
      return make(
        f.step.startsWith('grader') || f.step.startsWith('review') ? 'judge-defect' : 'infra',
        `the ${f.step} step could not judge: ${f.detail}`,
      )
    case 'grade':
      // #build-failure-record-person-gap: one line the builder can fix makes the pass count.
      if (f.lines.length > 0 && f.lines.every((l) => l.person))
        return make(
          'person-gap',
          `the grader says a decision must close: ${f.lines
            .filter((l) => l.person)
            .map((l) => l.gap)
            .join('; ')}`,
        )
      return make('judge', `the grader scored ${f.lines.map((l) => l.card).join(', ')} low`)
    case 'review':
      return make('judge', `the review found ${f.findings.length} blocking issue(s)`)
    case 'check': {
      if (facts.checkInfra) return make('infra', `the check could not judge the code: ${facts.checkInfra}`)
      const env = envSignature(facts.output)
      if (env) return make('env', env)
      if (red.length && facts.baseRedTests && red.every((t) => facts.baseRedTests!.includes(t))) {
        return make('inherited', `every red test is red on the base commit too: ${red.join(', ')}`, { masked: red })
      }
      if (red.length && facts.recurring && red.every((t) => facts.recurring!.includes(t))) {
        return make('env', `the same tests are red in other tickets' builds within the hour: ${red.join(', ')}`)
      }
      // #build-heldout-main-clash: steps green on the last candidate that went red once the main
      // line merged in point at the main line. A gate that failed beside them keeps it the code's.
      const sc = facts.stepClash
      if (sc && !f.also?.length && sc.red.length && sc.red.every((s) => sc.greenBefore.includes(s))) {
        return make(
          'conflict',
          `held-out step ${sc.red.join(', ')} passed on the last candidate and went red after the main line's tip merged in`,
        )
      }
      return make('code', red.length ? `red tests: ${red.join(', ')}` : `the check is red: ${f.cmd} (exit ${f.code})`)
    }
  }
}

/** The grader's part of a failure, whether it failed first or beside another gate. */
export function gradeOf(f: Failure | undefined): Extract<Failure, { kind: 'grade' }> | undefined {
  if (!f) return undefined
  if (f.kind === 'grade') return f
  return f.also?.find((x): x is Extract<Failure, { kind: 'grade' }> => x.kind === 'grade')
}

/** #build-dispute: the failure with the grade lines of `cards` taken out. A grade left with no
 *  line goes, and the next failure beside it moves up; none left means the pass is green. */
export function withoutLines(f: Failure, cards: string[]): Failure | undefined {
  const all = [f, ...(f.also ?? [])].map((x) => {
    const { also: _a, ...one } = x as Failure
    return one as Failure
  })
  const left = all.flatMap((x): Failure[] => {
    if (x.kind !== 'grade') return [x]
    const lines = x.lines.filter((l) => !cards.includes(l.card))
    return lines.length ? [{ ...x, lines }] : []
  })
  if (!left.length) return undefined
  const [first, ...rest] = left
  return rest.length ? ({ ...first, also: rest } as Failure) : first
}

/** The tests red in other tickets' builds since `since`, from the recurrence log's lines. */
export function recurringTests(lines: Array<{ at: string; ticket: string; tests: string[] }>, ticket: string, since: number): Set<string> {
  return new Set(lines.filter((l) => l.ticket !== ticket && Date.parse(l.at) >= since).flatMap((l) => l.tests))
}

/**
 * #build-router: the repair ladder. A pass whose fingerprint an earlier pass of the ticket
 * already had changed nothing. Each rung runs once per fingerprint, in order: a fresh pass told
 * that it repeats, then the arbiter when a judge's lines are in dispute, then the build stops.
 */
export type Rung = 'fresh' | 'arbiter' | 'stop'

export function nextRung(used: Rung[], disputed: boolean): Rung {
  if (!used.includes('fresh')) return 'fresh'
  if (disputed && !used.includes('arbiter')) return 'arbiter'
  return 'stop'
}

/** #build-budget-money: a ticket over this many times the median green ticket is flagged. */
export const OVER_BUDGET_MULTIPLE = 3
/** #build-budget-money-hard: a ticket over this many times the median green ticket stops. */
export const MONEY_STOP_MULTIPLE = 10

/** The two money lines of a ticket's builds: `over` flags the ticket, `stop` ends its build.
 *  Each is a multiple of the median of the tickets that went green, once there are five of
 *  them. Before that the median counts as the amount that puts `over` at `fallback`. */
export function moneyLines(greenCosts: number[], fallback = 20): { over: number; stop: number } {
  let median = fallback / OVER_BUDGET_MULTIPLE
  if (greenCosts.length >= 5) {
    const s = [...greenCosts].sort((a, b) => a - b)
    const mid = s.length / 2
    median = s.length % 2 ? s[Math.floor(mid)] : (s[mid - 1] + s[mid]) / 2
  }
  const cents = (usd: number) => Math.round(usd * 100) / 100
  return { over: cents(median * OVER_BUDGET_MULTIPLE), stop: cents(median * MONEY_STOP_MULTIPLE) }
}
