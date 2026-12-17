import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { check, finding, found, fixture, PROJ, reply, ticket, werk } from './pipea_lib.ts'

const fx = await fixture({
  tickets: { '01-one.md': ticket({ title: 'One' }) },
  targets: { test: 'true' },
  builders: [reply({ 'a.txt': '1\n' }), reply({ 'b.txt': '2\n' }), reply({ 'c.txt': '3\n' })],
  reviewers: [
    found(finding('HIGH', { impact: 'first issue of review one' })),
    found(finding('HIGH', { impact: 'second issue of review two' })),
    found(finding('CRITICAL', { impact: 'third issue that must never be asked for' })),
  ],
})
const ran = await werk(['run', 'app', '--wait'])
check(ran.code === 0, `run exited ${ran.code}: ${ran.err}${ran.out}`)
const steps = (await fx.pipeline()).steps
console.log(steps.filter((s) => s.id.includes('review') || s.kind === 'pass').map((s) => `${s.id}:${s.kind}:${s.result}:${s.label}`).join('\n'))
const b = fx.prompts('builder')
check(b.length === 3, `${b.length} builder prompts, not 3`)
check(b[1]?.includes('first issue of review one'), 'the prompt for pass 2 lacks the finding of review 1')
check(b[2]?.includes('second issue of review two'), 'the prompt for pass 3 lacks the finding of review 2')
check(!b[2]?.includes('first issue of review one'), 'the prompt for pass 3 holds the finding of review 1')
const t = (await fx.board()).tickets[0]
check(t.column === 'done' && t.passes === 3, `ticket ${t.column} after ${t.passes} passes`)
check(fx.launches('reviewer').length === 2, `${fx.launches('reviewer').length} reviewer sessions, not 2`)
check(!fx.prompts('reviewer').some((p) => p.includes('third')), 'a third review asked')
// A review step that ran a reviewer is a review. The step of pass 3 only shows the advice (its label says so) and starts no reviewer.
const all = steps.filter((s) => s.kind === 'review')
const reviews = all.filter((s) => !/advice only/.test(s.label))
check(reviews.length === 2, `the pipeline log shows ${reviews.length} review steps that ran, not exactly 2: ${all.map((r) => `${r.id}(${r.label})`).join(', ')}`)
check(all.length === 3 && all[2]?.result === 'green' && /advice only/.test(all[2]?.label), `the step of pass 3 is not an advice-only step: ${JSON.stringify(all[2])}`)
const third = steps.find((s) => s.id === 'app-01.b1.p3.review')
const detail = third?.detail ? readFileSync(join(PROJ, '.werk', third.detail), 'utf8') : ''
check(/advice/i.test(detail) && detail.includes('second issue of review two'), `the finding of review 2 is not shown as advice: ${detail}`)
console.log('prompts carry the findings; two reviews only; finding 2 is advice')
