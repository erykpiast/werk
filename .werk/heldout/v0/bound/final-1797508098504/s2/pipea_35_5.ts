import { check, fixture, grade, reply, result, sleep, ticket, verdict, werk } from './pipea_lib.ts'

const GAP = 'a.txt does not do it, see a.test.ts'
const fx = await fixture({
  tickets: { '01-one.md': ticket({ title: 'One', criteria: ['One lists items.', 'One handles an empty list.'] }) },
  targets: { test: 'true' },
  builders: [reply({ 'a.txt': '1\n' }), [{ wait: 120000 }, result()], reply({ 'c.txt': '3\n' })],
  graders: [
    grade(verdict('criterion-1', 2, { gap: GAP }), verdict('criterion-2', 5), verdict('card:app', 5), verdict('scope', 5)),
    // The new build's first grade: the gap is closed; the scope line scores low for a small detail that the last grade did not name, with no regression flag.
    grade(verdict('criterion-1', 5), verdict('criterion-2', 5), verdict('card:app', 5), verdict('scope', 2, { gap: 'a small detail in c.txt' })),
  ],
})
const started = await werk(['run', 'app'])
check(started.code === 0, `run exited ${started.code}: ${started.err}${started.out}`)
for (let i = 0; fx.prompts('builder').length < 2; i++) {
  check(i < 600, 'the second builder pass did not start')
  await sleep(100)
}
const stopped = await werk(['run', 'app', '--stop'])
check(stopped.code === 0, `stop exited ${stopped.code}: ${stopped.err}`)
let t = (await fx.board()).tickets[0]
console.log('after stop:', t.column, 'lastGrade pass', t.lastGrade?.pass, JSON.stringify(t.lastGrade?.lines?.map((l: any) => [l.item, l.passed])))
check(t.column === 'ready', `the ticket is ${t.column} after the stop, not ready`)
check(t.lastGrade?.lines?.some((l: any) => l.item === 'criterion-1' && !l.passed && l.gap === GAP), 'the last grade with its open gap is not kept')
const ran = await werk(['run', 'app', '--wait'])
check(ran.code === 0, `second run exited ${ran.code}: ${ran.err}${ran.out}`)
const asked = fx.prompts('grader')
check(asked.length === 2, `${asked.length} grader questions, not 2`)
const second = asked[1] ?? ''
check(second.includes('The earlier grade'), 'the first grade of the new build does not hold the earlier grade')
check(second.includes(`- criterion-1: score 2, gap: ${GAP}`), `the earlier gap is missing in:\n${second.slice(second.indexOf('## The earlier grade'))}`)
check(/Lines that passed:[\s\S]*- scope: score 5/.test(second), 'the passed lines are not in the earlier grade')
check(second.includes('fails only for a regression') && second.includes('A small detail that the earlier grade could have named does not fail it'), 'the grader is not told to check passed lines for a regression only')
t = (await fx.board()).tickets[0]
check(t.column === 'done' && t.builds === 2, `ticket ${t.column}, ${t.builds} builds`)
const steps = (await fx.pipeline()).steps
const b2 = steps.filter((s) => s.kind === 'pass' && s.id.startsWith('app-01.b2'))
console.log(b2.map((s) => `${s.id}:${s.result}`).join(' '))
check(b2.length === 1 && b2[0]?.result === 'green', `the first pass of the new build is not green: ${JSON.stringify(b2.map((s) => [s.id, s.result]))}`)
const scope = t.lastGrade.lines.find((l: any) => l.item === 'scope')
check(scope?.score === 2 && scope?.passed === true, `the small detail failed the scope line: ${JSON.stringify(scope)}`)
console.log('the new first grade received the last grade and its gap; a small unnamed detail did not fail the pass')
