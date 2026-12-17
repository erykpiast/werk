import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { check, fixture, MARKS, nothing, reply, startedSteps, ticket, werk } from './pipea_lib.ts'

// The end-to-end check writes a screenshot into the folder of its pass.
const e2e = join(MARKS, 'e2e.sh')
writeFileSync(e2e, '[ -n "$WERK_SHOTS_DIR" ] || exit 0\necho x > "$WERK_SHOTS_DIR/server-view.png"\ntouch "' + MARKS + '/shot-written"\nexit 0\n')
const fx = await fixture({
  tickets: { '01-one.md': ticket({ title: 'One', checks: ['e2e'] }) },
  targets: { e2e: `sh ${e2e}` },
  // Only server code changes: no component, style or page.
  builders: [reply({ 'core/server/list.ts': 'export const list = () => []\n' })],
  reviewers: [nothing()],
})
const ran = await werk(['run', 'app', '--wait'])
check(ran.code === 0, `run exited ${ran.code}: ${ran.err}${ran.out}`)
check(await Bun.file(join(MARKS, 'shot-written')).exists(), 'the end-to-end check wrote no screenshot, so the test proves nothing')
const kinds = startedSteps().map((s) => s.kind)
console.log(kinds.join(','))
check(!kinds.includes('visual'), 'the pipeline log shows a visual judge step')
check(kinds.includes('review'), 'no review ran')
check(fx.launches('visual-judge').length === 0, 'a visual judge session started')
const steps = (await fx.pipeline()).steps
check(steps.find((s) => s.kind === 'pass')?.result === 'green', 'the pass is not green')
const t = (await fx.board()).tickets[0]
check(t.column === 'done' && t.passes === 1, `ticket ${t.column} after ${t.passes} passes`)
console.log('no visual judge for a diff that changes no screen; pass green; ticket merged')
