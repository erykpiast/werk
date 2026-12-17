import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { check, finding, found, fixture, PROJ, reply, ticket, werk } from './pipea_lib.ts'

const low = finding('LOW', { impact: 'a style point of the first finding' })
const severe = finding('SEVERE', { area: 'tests', impact: 'a finding with a severity that nobody knows' })
const fx = await fixture({
  tickets: { '01-one.md': ticket({ title: 'One' }) },
  targets: { test: 'true' },
  builders: [reply({ 'a.txt': '1\n' }), reply({ 'b.txt': '2\n' })],
  reviewers: [found(low, severe), found()],
})
const ran = await werk(['run', 'app', '--wait'])
check(ran.code === 0, `run exited ${ran.code}: ${ran.err}${ran.out}`)
const steps = (await fx.pipeline()).steps
const passes = steps.filter((s) => s.kind === 'pass').map((s) => [s.id, s.result])
check(JSON.stringify(passes) === JSON.stringify([['app-01.b1.p1', 'green']]), `passes are ${JSON.stringify(passes)}`)
const t = (await fx.board()).tickets[0]
check(t.column === 'done' && t.passes === 1, `ticket ${t.column} after ${t.passes} passes`)
check(fx.prompts('builder').length === 1, 'a second builder pass started')
const reviews = steps.filter((s) => s.kind === 'review')
check(reviews.length === 1 && reviews[0]?.result === 'green', `review steps: ${JSON.stringify(reviews.map((r) => [r.id, r.result]))}`)
check(fx.launches('reviewer').length === 1, `${fx.launches('reviewer').length} reviewer sessions, not 1`)
const detail = readFileSync(join(PROJ, '.werk', reviews[0]?.detail ?? ''), 'utf8')
console.log(detail)
for (const part of ['LOW', 'a style point of the first finding', 'SEVERE', 'a finding with a severity that nobody knows'])
  check(detail.includes(part), `the record of the review lacks "${part}"`)
console.log('LOW and SEVERE findings recorded as written; one pass; one review')
