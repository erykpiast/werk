import { check, fixture, grade, reply, ticket, verdict, werk } from './pipea_lib.ts'

const fx = await fixture({
  tickets: { '01-one.md': ticket({ title: 'One' }) },
  targets: { test: 'true' },
  builders: [reply({ 'a.txt': '1\n' }), reply({ 'b.txt': '2\n' }), reply({ 'c.txt': '3\n' })],
  graders: [
    grade(verdict('criterion-1', 2, { gap: 'a.txt is empty' }), verdict('card:app', 4), verdict('scope', 4)),
    // The criterion gap is closed, but the card line broke: a regression flag.
    grade(verdict('criterion-1', 4), verdict('card:app', 2, { gap: 'the card asks for the old behaviour, which b.txt removed', regression: true }), verdict('scope', 4)),
    grade(verdict('criterion-1', 4), verdict('card:app', 4), verdict('scope', 4)),
  ],
})
const ran = await werk(['run', 'app', '--wait'])
check(ran.code === 0, `run exited ${ran.code}: ${ran.err}${ran.out}`)
const steps = (await fx.pipeline()).steps
console.log(steps.filter((s) => ['pass', 'grade', 'review'].includes(s.kind)).map((s) => `${s.id}:${s.kind}:${s.result}`).join('\n'))
const passes = steps.filter((s) => s.kind === 'pass').map((s) => [s.id, s.result])
check(JSON.stringify(passes) === JSON.stringify([['app-01.b1.p1', 'red'], ['app-01.b1.p2', 'red'], ['app-01.b1.p3', 'green']]), `passes are ${JSON.stringify(passes)}`)
const g2 = steps.find((s) => s.id === 'app-01.b1.p2.grade')
check(g2?.result === 'red', `the second grade is ${g2?.result}, not red`)
const b = fx.prompts('builder')
check(b.length === 3, `${b.length} builder prompts`)
check(b[2]?.includes('card:app') && b[2]?.includes('a regression') && b[2]?.includes('the card asks for the old behaviour'), `the prompt of pass 3 lacks the gap for the card line:\n${b[2]}`)
check(!b[2]?.includes('criterion-1 ('), 'the prompt of pass 3 names the closed criterion')
console.log('regression flag failed pass 2 and the gap for the card line reached pass 3')
