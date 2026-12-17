import { check, finding, found, fixture, pipelineEvents, reply, ticket, werk } from './pipea_lib.ts'

const fx = await fixture({
  tickets: { '01-one.md': ticket({ title: 'One' }) },
  targets: { test: 'true' },
  builders: [reply({ 'a.txt': '1\n' }), reply({ 'b.txt': '2\n' })],
  reviewers: [
    found(finding('HIGH', { area: 'tests', file: 'core/x/list.ts', line: 42, impact: 'the loop never ends on an empty list', fix: 'add a guard and a test for the empty list' })),
    found(),
  ],
})
const ran = await werk(['run', 'app', '--wait'])
check(ran.code === 0, `run exited ${ran.code}: ${ran.err}${ran.out}`)
const ev = pipelineEvents()
const at = (type: string, step: string) => ev.findIndex((e) => e.type === type && e.step === step)
const gradeEnd = at('pipeline:ended', 'app-01.b1.p1.grade')
const reviewStart = at('pipeline:started', 'app-01.b1.p1.review')
console.log('log positions: grade ended', gradeEnd, 'review started', reviewStart)
check(gradeEnd >= 0 && reviewStart > gradeEnd, 'the pipeline log shows no review step after the grader step')
const steps = (await fx.pipeline()).steps
const passes = steps.filter((s) => s.kind === 'pass').map((s) => [s.id, s.result])
check(JSON.stringify(passes) === JSON.stringify([['app-01.b1.p1', 'red'], ['app-01.b1.p2', 'green']]), `passes are ${JSON.stringify(passes)}`)
check(steps.find((s) => s.id === 'app-01.b1.p1.check-test')?.result === 'green' && steps.find((s) => s.id === 'app-01.b1.p1.grade')?.result === 'green', 'pass 1 was not green on checks and grader')
const b = fx.prompts('builder')
check(b.length === 2, `${b.length} builder prompts`)
console.log(b[1]?.split('\n').filter((l) => l.includes('HIGH')).join('\n'))
for (const part of ['HIGH', 'tests', 'core/x/list.ts', '42', 'the loop never ends on an empty list', 'add a guard and a test for the empty list'])
  check(b[1]?.includes(part), `the prompt of pass 2 lacks "${part}":\n${b[1]}`)
check(b[1]?.includes('core/x/list.ts:42'), 'file and line are not together in the prompt of pass 2')
console.log('review after the grader; pass 1 red; the finding reached pass 2 with all its fields')
