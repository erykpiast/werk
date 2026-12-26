/**
 * The flaky tests of a run and the one ticket that repairs them. See #build-flaky-ticket.
 *
 * A check that is red, then green when it runs again on the same code, holds a flaky test. The
 * run monitor lists these tests in one ticket (run-monitor.ts). Pure: it reads the sightings and
 * what each ticket lists, and says which tests no ticket has yet, and what the ticket says.
 */
import { analysis, criteriaOf, seen } from './monitor-judge.ts'
import type { Judged } from './monitor-judge.ts'
import { testKey } from './pass-history.ts'
import { fenced } from './quoted.ts'

export const FLAKY = 'flaky-tests'
/** The tests one ticket lists, at most, so it stays under the size limit of a ticket. The rest
 *  go into the next ticket. */
export const FLAKY_LIST = 12
const NAME_LENGTH = 160

/** A check that was red, then green on its rerun: in a builder pass, a merge or a full run.
 *  `tests`: the red tests of the first run, none when its output names no test. */
export type Flake = { ticket: string; at: string; cmds: string[]; tests: string[] }

/** One flaky test: the checks it was red in, the tickets that saw it, and when last. */
export type FlakyTest = { name: string; cmds: string[]; tickets: string[]; last: string }

const add = (list: string[], more: string[]) => {
  for (const x of more) if (!list.includes(x)) list.push(x)
}

/** The flaky tests by name, in the order of their first sighting. */
export function testsOf(flakes: Flake[]): Map<string, FlakyTest> {
  const out = new Map<string, FlakyTest>()
  for (const f of [...flakes].sort((a, b) => a.at.localeCompare(b.at))) {
    for (const raw of f.tests) {
      const name = testKey(raw)
      const t = out.get(name) ?? { name, cmds: [], tickets: [], last: f.at }
      add(t.cmds, f.cmds)
      add(t.tickets, [f.ticket])
      t.last = f.at
      out.set(name, t)
    }
  }
  return out
}

/** The title of a test inside its runner's name: what its source file holds. */
export const testTitle = (name: string): string =>
  name
    .split(/ [>›] |::/)
    .at(-1)!
    .trim()

/**
 * The tests that need a ticket. `listed`: the tests each ticket of the problem lists.
 * `mergedAt`: when each ticket of the run merged. A listed test is taken care of, until it is
 * flaky again after its ticket merged. A test waits while it is not on the main line: the ticket
 * that saw it did not merge, and `onMain` does not find it there, so a repair could not either.
 */
export function freshTests(
  tests: Map<string, FlakyTest>,
  listed: Map<string, string[]>,
  mergedAt: Map<string, string>,
  onMain: (name: string) => boolean,
): FlakyTest[] {
  const taken = (t: FlakyTest) =>
    [...listed].some(([id, names]) => {
      const merged = mergedAt.get(id)
      return names.includes(t.name) && (merged === undefined || t.last <= merged)
    })
  return [...tests.values()].filter((t) => !taken(t) && (t.tickets.some((id) => mergedAt.has(id)) || onMain(t.name)))
}

/** The merged tickets of the problem in a row, up to the last one, after whose merge a test they
 *  list was flaky again. */
export function noEffectRun(tests: Map<string, FlakyTest>, listed: Map<string, string[]>, mergedAt: Map<string, string>): number {
  const merged = [...listed]
    .flatMap(([id, names]) => {
      const at = mergedAt.get(id)
      return at === undefined ? [] : [{ at, again: names.some((n) => (tests.get(n)?.last ?? '') > at) }]
    })
    .sort((a, b) => a.at.localeCompare(b.at))
  return merged.reduce((run, m) => (m.again ? run + 1 : 0), 0)
}

/** The ticket for the flaky tests. `checks`: the checks it must pass. `judged`: what the agent
 *  of the finding found. With no judgement the ticket names the tests and the usual causes. */
export function flakyTicket(o: { tests: string[]; checks: string[]; judged?: Judged }): { title: string; text: string } {
  const title = o.judged?.title ?? 'Make the flaky tests of the run steady'
  const what = o.judged
    ? `Make each test below give the same result on every run. An agent read the tests and their red output; a test that joined the list later it did not read.\n\n${analysis(o.judged)}`
    : 'Find the cause of each one and remove it, so that the test gives the same result on every run. Usual causes are a fixed wait in place of a signal, state that two tests share, an order that the code does not keep, and a time limit that a busy machine passes. The fault can be in the code that the test checks.'
  const text = `title: ${title}
cites:
blocked_by:
stories:
touches: tests

## What to build

Each test below was red, and then green when the same check ran again on the same code. ${what}

Do not add a rerun or a retry, do not raise a time limit, and do not skip or delete a test. Run each test many times, also beside the other tests. A test that is not in this tree belongs to a ticket that did not merge: leave it, and say so.

${fenced(o.tests.map((t) => t.slice(0, NAME_LENGTH)).join('\n'))}
${o.judged ? `\n${seen(o.judged, 'What the agent saw:')}\n` : ''}
## Acceptance criteria

- [ ] Each test listed above gives the same result on every run
- [ ] Each behaviour that a test checked before is still checked${criteriaOf(o.judged)}

## Checks

${o.checks.map((c) => `- \`${c}\``).join('\n')}
`
  return { title, text }
}
