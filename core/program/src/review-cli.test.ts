import { afterEach, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { readRecords } from '@werk/fake-agent'
import { call } from './wire-client.ts'
import { finding, grade, PASS_ALL, reply, result, runProject, say, ticketText } from './run-testkit.ts'

type Project = Awaited<ReturnType<typeof runProject>>
const projects: Project[] = []
afterEach(async () => {
  for (const p of projects.splice(0)) await p.cleanup()
})
const open = async (options: Partial<Parameters<typeof runProject>[0]> & Pick<Parameters<typeof runProject>[0], 'replies'>) => {
  const p = await runProject({ tickets: { '01-one.md': ticketText('One') }, targets: { test: 'true' }, ...options })
  projects.push(p)
  return p
}
const found = (...lines: string[]) => [say(lines.join('\n')), result(0.1)]
const prompts = (p: Project, role: string) =>
  readRecords(p.scriptPath)
    .filter((r) => r.kind === 'message' && r.role === role)
    .map((r) => r.text ?? '')
const launches = (p: Project, role: string) => readRecords(p.scriptPath).filter((r) => r.kind === 'launch' && r.role === role)
const steps = async (p: Project, kind: string) => (await call(p.url, 'pipeline.read', {})).steps.filter((s) => s.kind === kind)

test('a HIGH finding fails the pass and reaches the next builder prompt, and a LOW finding does not fail the pass', async () => {
  const p = await open({
    replies: [reply({ 'a.txt': '1\n' }), reply({ 'b.txt': '2\n' })],
    reviewers: [
      found(finding('HIGH', { impact: 'the loop never ends' }), finding('LOW', { impact: 'a style point' })),
      found(finding('LOW', { impact: 'still a style point' })),
    ],
  })
  expect((await p.run(['run', 'app', '--wait'])).code).toBe(0)
  const builder = prompts(p, 'builder')
  expect(builder).toHaveLength(2)
  expect(builder[1]).toContain('the reviewer failed:')
  expect(builder[1]).toContain('- [HIGH] design, a.txt:1: the loop never ends Fix: change it')
  expect(builder[1]).not.toContain('a style point')
  expect((await p.board()).tickets[0]).toMatchObject({ column: 'done', passes: 2, spent: 1 })
  const reviews = await steps(p, 'review')
  expect(reviews.map((s) => [s.result, s.gate, s.cause])).toEqual([
    ['red', 'review', 'judge'],
    ['green', undefined, undefined],
  ])
  // The findings of every severity are on the record of the step.
  expect(readFileSync(join(p.dir, '.werk', reviews[1]?.detail ?? ''), 'utf8')).toContain('still a style point')
  const pipeline = await call(p.url, 'pipeline.read', {})
  expect(pipeline.steps.filter((s) => s.kind === 'pass').map((s) => [s.result, s.gate])).toEqual([
    ['red', 'review'],
    ['green', undefined],
  ])
})

test('the reviewer has the read tool list and no permission to ask, and it reads after the grader only', async () => {
  const p = await open({ replies: [reply({ 'a.txt': '1\n' })] })
  await p.run(['run', 'app', '--wait'])
  const launch = launches(p, 'reviewer')[0]
  const args = launch?.args ?? []
  expect(args[args.indexOf('--allowedTools') + 1]).toBe('Read,Grep,Glob,Bash(git diff:*),Bash(git log:*),Bash(git show:*)')
  expect(args[args.indexOf('--permission-mode') + 1]).toBe('dontAsk')
  expect(prompts(p, 'reviewer')[0]).toContain('+1')
  expect(launches(p, 'visual-judge')).toHaveLength(0)
})

test('a pass whose grader is red gets no review', async () => {
  const p = await open({
    replies: [reply({ 'a.txt': '1\n' }), reply({ 'b.txt': '2\n' })],
    graders: [
      grade('{"item":"criterion-1","score":1,"gap":"nothing"}', '{"item":"card:app","score":5,"gap":""}', '{"item":"scope","score":5,"gap":""}'),
      grade(...PASS_ALL),
    ],
  })
  await p.run(['run', 'app', '--wait'])
  expect(launches(p, 'reviewer')).toHaveLength(1)
})

test('a finding with a missing or an unknown severity is recorded and blocks nothing', async () => {
  const p = await open({
    replies: [reply({ 'a.txt': '1\n' })],
    reviewers: [found(finding('URGENT'), JSON.stringify({ area: 'tests', file: 'a.txt', impact: 'no severity here', fix: 'name one' }))],
  })
  expect((await p.run(['run', 'app', '--wait'])).code).toBe(0)
  expect((await p.board()).tickets[0]).toMatchObject({ column: 'done', passes: 1, spent: 0 })
  expect(readFileSync(join(p.dir, '.werk', (await steps(p, 'review'))[0]?.detail ?? ''), 'utf8')).toContain('no severity here')
})

test("a reviewer that ends without an answer is a judge defect that costs the ticket no pass, and the next review is the build's first", async () => {
  const p = await open({
    replies: [reply({ 'a.txt': '1\n' }), reply({ 'b.txt': '2\n' })],
    reviewers: [[{ crash: 1 }], found()],
  })
  await p.run(['run', 'app', '--wait'])
  expect(prompts(p, 'builder')[1]).toContain('the reviewer failed:')
  expect(prompts(p, 'builder')[1]).toContain('its session ended without an answer')
  expect((await p.board()).tickets[0]).toMatchObject({ column: 'done', passes: 2, spent: 0, free: 1 })
})

test('a build reviews twice at most: the third pass merges with no review, and the finding of the second review is advice', async () => {
  const p = await open({
    replies: [reply({ 'a.txt': '1\n' }), reply({ 'b.txt': '2\n' }), reply({ 'c.txt': '3\n' })],
    reviewers: [
      found(finding('HIGH', { impact: 'first issue' })),
      found(finding('HIGH', { impact: 'second issue' })),
      found(finding('CRITICAL', { impact: 'third issue' })),
    ],
  })
  expect((await p.run(['run', 'app', '--wait'])).code).toBe(0)
  expect(launches(p, 'reviewer')).toHaveLength(2)
  expect(prompts(p, 'builder')[2]).toContain('second issue')
  expect((await p.board()).tickets[0]).toMatchObject({ column: 'done', passes: 3, spent: 2 })
  const reviews = await steps(p, 'review')
  expect(reviews.map((s) => s.result)).toEqual(['red', 'red', 'green'])
  const advice = readFileSync(join(p.dir, '.werk', reviews[2]?.detail ?? ''), 'utf8')
  expect(advice).toContain('Advice, which blocks nothing')
  expect(advice).toContain('second issue')
})

test('a pass whose diff changes no screen runs no visual judge, even when screenshots exist', async () => {
  const p = await open({ replies: [reply({ 'a.txt': '1\n' })], targets: { test: 'echo x > "$$WERK_SHOTS_DIR/a.png"' } })
  expect((await p.run(['run', 'app', '--wait'])).code).toBe(0)
  expect(launches(p, 'visual-judge')).toHaveLength(0)
  expect(await steps(p, 'visual')).toHaveLength(0)
})

test('a changed screen with no screenshot runs no visual judge', async () => {
  const p = await open({ replies: [reply({ 'client/Card.tsx': 'export {}\n' })] })
  expect((await p.run(['run', 'app', '--wait'])).code).toBe(0)
  expect(launches(p, 'visual-judge')).toHaveLength(0)
})

test('a changed screen with screenshots is judged as a step of its own, and a blocking finding fails the pass with the screenshot in the next prompt', async () => {
  const p = await open({
    replies: [reply({ 'client/Card.tsx': 'export {}\n' }), reply({ 'client/Card.tsx': 'export const a = 1\n' })],
    targets: { test: 'echo x > "$$WERK_SHOTS_DIR/narrow.png"' },
    judges: [found(finding('HIGH', { file: 'narrow.png', impact: 'the state text wraps below the header' })), found()],
  })
  expect((await p.run(['run', 'app', '--wait'])).code).toBe(0)
  const judge = prompts(p, 'visual-judge')[0] ?? ''
  expect(judge).toMatch(/- \S+narrow\.png/)
  expect(launches(p, 'visual-judge')[0]?.args).toContain('dontAsk')
  const builder = prompts(p, 'builder')[1] ?? ''
  expect(builder).toContain('the visual judge failed:')
  expect(builder).toContain('the state text wraps below the header')
  expect(builder).toContain('The screenshots are in')
  expect((await p.board()).tickets[0]).toMatchObject({ column: 'done', passes: 2, spent: 1 })
  const visual = await steps(p, 'visual')
  expect(visual.map((s) => [s.result, s.gate])).toEqual([
    ['red', 'visual'],
    ['green', undefined],
  ])
  expect(visual[0]?.cost?.usd).toBeGreaterThan(0)
})

// Pass 1 leaves a screenshot in its folder, so a pass 2 that is green proves it got a folder of its own, empty again.
test('the end-to-end check of each pass sees its own empty screenshot folder, outside the worktree', async () => {
  const p = await open({
    tickets: { '01-one.md': ticketText('One', '', ['e2e']) },
    replies: [reply({ 'a.txt': '1\n' }), reply({ 'b.txt': '2\n' })],
    targets: {
      e2e: `test -d "$$WERK_SHOTS_DIR" && test -z "$$(ls -A "$$WERK_SHOTS_DIR")" && case "$$WERK_SHOTS_DIR" in "$$PWD"/*) exit 1;; esac && echo x > "$$WERK_SHOTS_DIR/a.png"`,
    },
    reviewers: [found(finding('HIGH')), found()],
  })
  expect((await p.run(['run', 'app', '--wait'])).code).toBe(0)
  expect((await p.board()).tickets[0]).toMatchObject({ column: 'done', passes: 2, spent: 1 })
})
