import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { check, finding, found, fixture, MARKS, nothing, pipelineEvents, reply, ticket, werk } from './pipea_lib.ts'

// The end-to-end check lists its screenshot folder when it starts, then writes a screenshot of the chat at its narrowest width.
const e2e = join(MARKS, 'e2e.sh')
writeFileSync(
  e2e,
  `[ -n "$WERK_SHOTS_DIR" ] || exit 0
n=$(ls "${MARKS}" | grep -c '^e2e\\.[0-9]*\\.dir$'); n=$((n + 1))
echo "$WERK_SHOTS_DIR" > "${MARKS}/e2e.$n.dir"
ls -A "$WERK_SHOTS_DIR" > "${MARKS}/e2e.$n.start"
echo x > "$WERK_SHOTS_DIR/chat-390.png"
exit 0
`,
)
const IMPACT = 'the state text wraps below the header row'
const fx = await fixture({
  tickets: { '01-one.md': ticket({ title: 'One', checks: ['e2e'] }) },
  targets: { e2e: `sh ${e2e}` },
  builders: [reply({ 'client/Chat.tsx': 'export const Chat = () => null\n' }), reply({ 'client/Chat.tsx': 'export const Chat = () => 1\n' })],
  reviewers: [nothing(), nothing()],
  judges: [found(finding('HIGH', { area: 'design', file: 'chat-390.png', line: 1, impact: IMPACT, fix: 'keep the state text in the header row' })), nothing()],
})
const ran = await werk(['run', 'app', '--wait'])
check(ran.code === 0, `run exited ${ran.code}: ${ran.err}${ran.out}`)
const ev = pipelineEvents()
const at = (type: string, step: string) => ev.findIndex((e) => e.type === type && e.step === step)
const reviewEnd = at('pipeline:ended', 'app-01.b1.p1.review')
const visualStart = at('pipeline:started', 'app-01.b1.p1.visual')
console.log('review ended at', reviewEnd, 'visual started at', visualStart)
check(reviewEnd >= 0 && visualStart > reviewEnd, 'the pipeline log shows no visual judge step after the review step')
const steps = (await fx.pipeline()).steps
const visual = steps.find((s) => s.id === 'app-01.b1.p1.visual')
console.log(JSON.stringify(visual))
check(visual?.kind === 'visual' && typeof visual.wallMs === 'number' && visual.cost && typeof visual.cost.tokens === 'object', `the visual step has no wall time and tokens of its own: ${JSON.stringify(visual)}`)
const passes = steps.filter((s) => s.kind === 'pass').map((s) => [s.id, s.result])
check(passes[0]?.[1] === 'red', `pass 1 is ${passes[0]?.[1]}, not red`)
check(passes.length === 2 && passes[1]?.[1] === 'green', `passes are ${JSON.stringify(passes)}`)
const dirs = readdirSync(MARKS).filter((n) => /^e2e\.\d+\.dir$/.test(n)).sort()
const dir = (i: number) => readFileSync(join(MARKS, dirs[i] as string), 'utf8').trim()
const start = (i: number) => readFileSync(join(MARKS, (dirs[i] as string).replace('.dir', '.start')), 'utf8').trim()
console.log('e2e runs:', dirs.length, dirs.map((_, i) => `${dir(i)} start=[${start(i)}]`).join(' ; '))
check(dirs.length >= 2, `the end-to-end check ran ${dirs.length} times`)
check(start(0) === '', `the folder of pass 1 was not empty at the start: ${start(0)}`)
check(start(1) === '', `the end-to-end check of pass 2 started with screenshots in its folder: [${start(1)}]`)
check(dir(0) !== dir(1), 'passes 1 and 2 share one screenshot folder')
const b = fx.prompts('builder')
check(b.length === 2, `${b.length} builder prompts`)
check(b[1]?.includes(IMPACT), `the prompt for pass 2 lacks the finding:\n${b[1]}`)
check(b[1]?.includes('chat-390.png'), 'the prompt for pass 2 does not name the screenshot')
const norm = (p: string) => p.replace(/^\/private/, '')
check(norm(b[1] ?? '').includes(norm(dir(0))), `the prompt for pass 2 does not give the folder of the screenshot ${dir(0)}`)
const judge = fx.prompts('visual-judge')[0] ?? ''
check(judge.includes('chat-390.png'), 'the visual judge was not given the screenshot of its own pass')
console.log('visual judge after review with its own cost record; pass 1 red; finding and screenshot in the prompt of pass 2; pass 2 folder empty')
