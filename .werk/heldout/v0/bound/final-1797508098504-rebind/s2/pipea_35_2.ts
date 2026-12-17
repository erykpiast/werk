import { check, fixture, grade, reply, ticket, verdict, werk } from './pipea_lib.ts'

const fx = await fixture({
  tickets: { '01-one.md': ticket({ title: 'One' }) },
  targets: { test: 'true' },
  builders: [reply({ 'a.txt': '1\n' }), reply({ 'b.txt': '2\n' })],
  graders: [
    grade(verdict('criterion-1', 2, { gap: 'a.txt is empty' }), verdict('card:app', 4), verdict('scope', 4)),
    // The gap is closed. The card line scores 2 with no regression flag.
    grade(verdict('criterion-1', 4), verdict('card:app', 2, { gap: 'a detail of the card' }), verdict('scope', 4)),
  ],
})
const ran = await werk(['run', 'app', '--wait'])
check(ran.code === 0, `run exited ${ran.code}: ${ran.err}${ran.out}`)
const steps = (await fx.pipeline()).steps
console.log(steps.filter((s) => ['pass', 'grade', 'review'].includes(s.kind)).map((s) => `${s.id}:${s.kind}:${s.result}`).join('\n'))
const passes = steps.filter((s) => s.kind === 'pass').map((s) => [s.id, s.result])
check(JSON.stringify(passes) === JSON.stringify([['app-01.b1.p1', 'red'], ['app-01.b1.p2', 'green']]), `passes are ${JSON.stringify(passes)}`)
const g2 = steps.find((s) => s.id === 'app-01.b1.p2.grade')
check(g2?.result === 'green', `the second grade is ${g2?.result}, not green`)
const review = steps.find((s) => s.kind === 'review')
check(review && String(review.id).includes('.p2'), 'the review did not run for pass 2')
check(fx.launches('reviewer').length === 1, `${fx.launches('reviewer').length} reviewer launches`)
check(!fx.prompts('builder')[2], 'a third builder pass started')
const t = (await fx.board()).tickets[0]
const card = t.lastGrade?.lines.find((l: any) => l.item === 'card:app')
console.log(JSON.stringify(card))
check(card?.score === 2 && card?.passed === true && card?.regression === false, `the card line is not kept as forgiven: ${JSON.stringify(card)}`)
check(t.column === 'done' && t.passes === 2, `ticket ${t.column} after ${t.passes} passes`)
console.log('card line 2 without a flag did not fail the pass; pass 2 green; review ran for pass 2')
