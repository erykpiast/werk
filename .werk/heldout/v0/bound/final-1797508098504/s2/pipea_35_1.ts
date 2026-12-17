import { check, fixture, grade, reply, result, sleep, ticket, verdict, werk } from './pipea_lib.ts'

const GAP = 'the test core/x/list.test.ts line 14 still fails on an empty list'
const fx = await fixture({
  tickets: { '01-one.md': ticket({ title: 'One', criteria: ['One lists items.', 'One handles an empty list.'] }) },
  targets: { test: 'true' },
  // Pass 2 waits, so that the state after the first grade can be read.
  builders: [reply({ 'a.txt': '1\n' }), [{ wait: 120000 }, result()]],
  graders: [grade(verdict('criterion-1', 2, { gap: GAP }), verdict('criterion-2', 4), verdict('card:app', 4), verdict('scope', 4))],
})
const started = await werk(['run', 'app'])
check(started.code === 0, `run exited ${started.code}: ${started.err}${started.out}`)
for (let i = 0; fx.prompts('builder').length < 2; i++) {
  check(i < 600, 'the second builder pass did not start')
  await sleep(100)
}
const steps = (await fx.pipeline()).steps
console.log(steps.map((s) => `${s.id}:${s.kind}:${s.result ?? 'running'}${s.gate ? `:${s.gate}` : ''}`).join('\n'))
const p1 = steps.find((s) => s.id === 'app-01.b1.p1')
check(p1?.result === 'red', `pass 1 is ${p1?.result}, not red`)
check(steps.find((s) => s.id === 'app-01.b1.p1.grade')?.result === 'red', 'the grade step of pass 1 is not red')
check(steps.every((s) => s.kind !== 'review'), 'a review step exists after a red first grade')
check(fx.launches('reviewer').length === 0, 'a reviewer started for the red pass')
const builder = fx.prompts('builder')
check(builder[1]?.includes('criterion-1') && builder[1]?.includes(GAP), `the brief of pass 2 lacks the gap with its test file:\n${builder[1]}`)
check(builder[1]?.includes('core/x/list.test.ts'), 'the test file is not in the brief of pass 2')
check(!builder[1]?.includes('criterion-2 (') && !builder[1]?.includes('- scope'), 'the brief of pass 2 names a line that passed')
const t = (await fx.board()).tickets[0]
console.log(JSON.stringify(t.lastGrade))
check(t.lastGrade?.pass === 1, `the grade of pass 1 is not kept with the ticket: ${JSON.stringify(t.lastGrade)}`)
const l = (item: string) => t.lastGrade.lines.find((x: any) => x.item === item)
check(l('criterion-1')?.score === 2 && l('criterion-1')?.passed === false && l('criterion-1')?.gap === GAP, 'criterion-1 is not kept as failed with its gap')
check(['criterion-2', 'card:app', 'scope'].every((i) => l(i)?.score === 4 && l(i)?.passed === true), 'the other lines are not kept as passed with 4')
await werk(['run', 'app', '--stop'])
console.log('pass 1 red from the grader, no review, the gap with its test file in the brief of pass 2, grade kept on the ticket')
