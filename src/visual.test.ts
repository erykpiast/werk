import { describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { foldPasses, readPipeline } from './pipeline.ts'
import type { PassFacts } from './pipeline.ts'
import { buildTicket, fakeClaude, MAKEFILE, makeRepo, planTicket, runCli, writeLog } from './testing/fixture.ts'
import { JUDGES, SPEC, ticket } from './testing/samples.ts'
import type { FakeRule } from './testing/fake-claude.ts'
import { UI_PRINCIPLES } from './visual-parse.ts'

const FAST = ['--wait', '--timeout', '20', '--silence', '5', '--check-timeout', '20']

/** A check that takes the screenshot of one screen: the builder's done.txt stands in for it.
 *  With no folder named, as in the merge queue, it takes none. */
const SHOTS_MAKEFILE = `${MAKEFILE}shots:\n\t@if [ -n "$$WERK_SHOTS" ] && [ -f done.txt ]; then cp done.txt "$$WERK_SHOTS/home.png"; fi\n`
const CHECKS = '- `make test`\n- `make shots`'

function setup(o: { checks?: string } = {}) {
  const repo = makeRepo({ Makefile: SHOTS_MAKEFILE })
  writeLog(repo, [
    { id: 'kid', dependsOn: ['base'], body: 'The header looks exactly like this:\n![Head](/api/image?name=head.png)' },
    { id: 'base', body: 'Base body.' },
    { id: UI_PRINCIPLES, body: 'Text never leaves its box.' },
  ])
  const id = planTicket(repo, { text: ticket({ title: 'List', cites: 'kid', stories: '2', checks: o.checks ?? CHECKS }), spec: SPEC })
  return { repo, id }
}

const passesOf = (repo: string): Array<PassFacts & Record<string, any>> => foldPasses(readPipeline(join(repo, '.werk', 'pipeline.jsonl')))
const judge = (result: string, times?: number): FakeRule => ({ role: 'visual-judge', result, ...(times ? { times } : {}) })
const high = JSON.stringify([{ severity: 'HIGH', file: 'home.png', impact: 'the title overlaps the button', fix: 'truncate the title' }])

describe('the visual judge (#pipe-visual-review)', () => {
  test('a pass whose checks take no screenshot runs no visual judge', async () => {
    const { repo, id } = setup({ checks: '- `make test`' })
    const fake = fakeClaude([...JUDGES, judge('[]'), { files: { 'done.txt': 'v1' } }])
    const r = await buildTicket(repo, fake, id)
    expect(r).toMatchObject({ result: 'green', passes: 1 })
    expect(fake.calls().some((c) => c.role === 'visual-judge')).toBe(false)
  })

  test("a screenshot from the pass's folder reaches the judge with the principles and the card images, read-only", async () => {
    const { repo, id } = setup()
    const fake = fakeClaude([...JUDGES, judge('[]'), { files: { 'done.txt': 'v1' } }])
    const r = await buildTicket(repo, fake, id)
    expect(r).toMatchObject({ result: 'green', passes: 1 })
    const [call] = fake.calls().filter((c) => c.role === 'visual-judge')
    const folder = join(realpathSync(repo), '.werk', 'runs', 'B1', 'shots-1')
    expect(call.prompt).toContain(`- ${folder}/home.png\n  A new screen`)
    expect(call.prompt).toContain('Text never leaves its box.')
    expect(call.prompt).toMatch(
      /head\.png \(on #kid, "Head"\)\n {2}Text around it: The header looks exactly like this:\n {2}\(a cited card\)/,
    )
    // Read is its whole tool set, and it may read the screenshot folder outside the worktree.
    expect(call.argv).toContain('--restricted')
    expect(call.argv[call.argv.indexOf('--tools') + 1]).toBe('Read')
    expect(call.argv[call.argv.indexOf('--add-dir') + 1]).toBe(folder)
    expect(passesOf(repo)[0]).toMatchObject({ green: true, visual: [], visualShots: ['home.png'] })
    // #ms-visual-cost: the judge is a step of its own in the pipeline log, with its time and cost.
    const steps = readPipeline(join(repo, '.werk', 'pipeline.jsonl')).filter((e) => (e.payload as { name?: string }).name === 'visual-1')
    expect(steps.map((e) => e.type)).toEqual(['step.started', 'step.ended'])
    expect(steps[1].payload).toMatchObject({
      step: 'session',
      pass: 1,
      result: 'ok',
      ms: expect.any(Number),
      costUsd: expect.any(Number),
      tokens: expect.any(Object),
    })
  })

  test('the judge looks only after the code review passed', async () => {
    const { repo, id } = setup()
    const blocking = JSON.stringify([{ area: 'tests', severity: 'HIGH', impact: 'no test' }])
    const fake = fakeClaude([
      JUDGES[0],
      { role: 'reviewer', times: 1, result: blocking },
      JUDGES[1],
      judge('[]'),
      { files: { 'done.txt': 'v1' } },
    ])
    await buildTicket(repo, fake, id)
    const order = fake.calls().flatMap((c) => (c.role === 'reviewer' ? ['review'] : c.role === 'visual-judge' ? ['visual'] : []))
    expect(order).toEqual(['review', 'review', 'visual'])
  })

  test('a HIGH finding fails the pass, the next brief names the screenshot, and the next pass starts with an empty folder', async () => {
    const { repo, id } = setup()
    const fake = fakeClaude([
      ...JUDGES,
      judge(high, 1),
      judge('[]'),
      { match: 'You are pass 1 of', files: { 'done.txt': 'v1' } },
      { files: { 'done.txt': 'v2' } },
    ])
    const r = await buildTicket(repo, fake, id)
    expect(r).toMatchObject({ result: 'green', passes: 2 })
    expect(passesOf(repo)[0]).toMatchObject({ green: false, failure: 'review', visual: [{ area: 'visual', severity: 'HIGH' }] })
    const pass2 = fake.calls().find((c) => c.prompt.includes('You are pass 2'))!
    expect(pass2.prompt).toContain('- HIGH (visual) home.png — the title overlaps the button Fix: truncate the title')
    expect(pass2.prompt).toContain('A visual finding names the screenshot the visual judge looked at.')
    expect(readFileSync(join(repo, '.werk', 'runs', 'B1', 'shots-2', 'home.png'), 'utf8')).toBe('v2')
  })

  test('a screen the same as on the main line is not judged; a changed one is judged beside it', async () => {
    const { repo, id } = setup()
    const main = join(repo, '.werk', 'visual-main')
    mkdirSync(main, { recursive: true })
    writeFileSync(join(main, 'home.png'), 'v1')
    const same = fakeClaude([...JUDGES, judge('[]'), { files: { 'done.txt': 'v1' } }])
    await buildTicket(repo, same, id)
    expect(same.calls().some((c) => c.role === 'visual-judge')).toBe(false)

    const { repo: repo2, id: id2 } = setup()
    mkdirSync(join(repo2, '.werk', 'visual-main'), { recursive: true })
    writeFileSync(join(repo2, '.werk', 'visual-main', 'home.png'), 'v0')
    const changed = fakeClaude([...JUDGES, judge('[]'), { files: { 'done.txt': 'v1' } }])
    await buildTicket(repo2, changed, id2)
    const [call] = changed.calls().filter((c) => c.role === 'visual-judge')
    expect(call.prompt).toContain(`The same screen on the main line: ${join(realpathSync(repo2), '.werk', 'visual-main', 'home.png')}`)
  })

  test('an answer with no JSON is a broken step, not a finding', async () => {
    const { repo, id } = setup()
    const fake = fakeClaude([...JUDGES, judge('it looks fine', 1), judge('[]'), { files: { 'done.txt': 'v1' } }])
    await buildTicket(repo, fake, id)
    expect(passesOf(repo)[0]).toMatchObject({ green: false, failure: 'step', visual: null })
  })

  test("a merge keeps the ticket's last screenshots as the main line's", async () => {
    const { repo } = setup()
    const fake = fakeClaude([...JUDGES, judge('[]'), { files: { 'done.txt': 'v1' } }])
    const r = await runCli(repo, fake, ['run', 'r1', ...FAST])
    expect(r.code).toBe(0)
    const main = join(repo, '.werk', 'visual-main')
    expect(existsSync(main) && readdirSync(main)).toEqual(['home.png'])
    expect(readFileSync(join(main, 'home.png'), 'utf8')).toBe('v1')
  })
})
