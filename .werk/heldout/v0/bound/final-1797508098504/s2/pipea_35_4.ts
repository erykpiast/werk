import { check, fixture, grade, reply, ticket, verdict, werk } from './pipea_lib.ts'

const fx = await fixture({
  tickets: { '01-one.md': ticket({ title: 'One', criteria: ['C1 holds.', 'C2 holds.', 'C3 holds.'] }) },
  targets: { test: 'true' },
  builders: [reply({ 'a.txt': '1\n' }), reply({ 'b.txt': '2\n' })],
  graders: [
    // No verdict for criterion-2.
    grade(verdict('criterion-1', 5), verdict('criterion-3', 5), verdict('card:app', 5), verdict('scope', 5)),
    // The answer to the question about criterion-2 alone.
    grade(verdict('criterion-2', 1, { gap: 'C2 is not built, see c2.test.ts' })),
    grade(verdict('criterion-1', 5), verdict('criterion-2', 5), verdict('criterion-3', 5), verdict('card:app', 5), verdict('scope', 5)),
  ],
})
const ran = await werk(['run', 'app', '--wait'])
check(ran.code === 0, `run exited ${ran.code}: ${ran.err}${ran.out}`)
const steps = (await fx.pipeline()).steps
console.log(steps.filter((s) => s.id.includes('.p1')).map((s) => `${s.id}:${s.kind}:${s.result}${s.gate ? `:${s.gate}` : ''}`).join('\n'))
const asked = fx.prompts('grader')
check(asked.length === 3, `${asked.length} grader questions, not 3 (two for pass 1, one for pass 2)`)
const items = (text: string) => text.slice(text.indexOf('## Items to judge'), text.indexOf('## How to answer'))
const first = items(asked[0] ?? '')
for (const id of ['criterion-1', 'criterion-2', 'criterion-3', 'card:app', 'scope']) check(first.includes(`- ${id}:`), `the first question lacks ${id}`)
const second = items(asked[1] ?? '')
check(second.includes('- criterion-2:'), 'the second question does not name criterion-2')
for (const id of ['criterion-1', 'criterion-3', 'card:app', 'scope']) check(!second.includes(`- ${id}:`), `the second question names ${id}`)
const p1 = steps.find((s) => s.id === 'app-01.b1.p1')
check(p1?.result === 'red', `pass 1 is ${p1?.result}, not red`)
const p1agents = steps.filter((s) => s.kind === 'agent' && s.id.startsWith('app-01.b1.p1.grade'))
check(p1agents.length === 2, `the pass record shows ${p1agents.length} grader sessions, not 2 (one question and one extra)`)
check(fx.prompts('builder')[1]?.includes('criterion-2') && fx.prompts('builder')[1]?.includes('C2 is not built, see c2.test.ts'), 'the brief of pass 2 lacks the gap of C2')
check(!/- criterion-[13] \(/.test(fx.prompts('builder')[1] ?? ''), 'the brief of pass 2 names C1 or C3')
const t = (await fx.board()).tickets[0]
check(t.column === 'done' && t.passes === 2, `ticket ${t.column} after ${t.passes} passes`)
console.log('one extra question for criterion-2 only; pass 1 red because of criterion-2')
