import { describe, expect, test } from 'bun:test'
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { foldBoard } from './board.ts'
import { build, freeSinceDeath } from './build.ts'
import type { Gate } from './build.ts'
import { MAX_DIFF_CHARS } from './grade.ts'
import { followUpText } from './heldout-text.ts'
import type { BoardEvent } from './board.ts'
import { fold } from './fold.ts'
import { foldPasses, readPipeline } from './pipeline.ts'
import type { BuildStepEnded, PassFacts, PipelineEvent, StepRef } from './pipeline.ts'
import { stageOf } from './measures.ts'
import { buildTicket, fakeClaude, git, MAKEFILE, makeRepo, planTicket, readJsonl, runCli, writeLog } from './testing/fixture.ts'
import { JUDGES, SPEC, ticket } from './testing/samples.ts'

import type { FakeRule } from './testing/fake-claude.ts'

const judged = (rules: FakeRule[], judges: FakeRule[] = JUDGES) => fakeClaude([...judges, ...rules])

function setup(o: { checks?: string; blockedBy?: string[] } = {}) {
  const repo = makeRepo({ Makefile: MAKEFILE })
  writeLog(
    repo,
    [
      { id: 'root', body: 'The root decision.' },
      { id: 'kid', parent: 'root', dependsOn: ['base'], body: 'Kid body.' },
      { id: 'base', body: 'Base body.' },
    ],
    [
      { type: 'node.added', payload: { id: 'kid:opt0', kind: 'option', title: 'Keep it in memory', why_not: 'it is lost on restart' } },
      { type: 'edge.added', payload: { from: 'kid:opt0', to: 'kid', type: 'alternative_to' } },
    ],
  )
  const id = planTicket(repo, {
    text: ticket({ title: 'List', cites: 'kid', stories: '2', checks: o.checks }),
    spec: SPEC,
    blockedBy: o.blockedBy,
  })
  return { repo, id }
}

/** Append one board event, the way the board's own controls do. */
function appendBoard(repo: string, type: string, payload: Record<string, unknown>) {
  const seq = boardEvents(repo).length + 1
  appendFileSync(
    join(repo, '.werk', 'board.jsonl'),
    JSON.stringify({ seq, at: '2026-10-01T10:00:00.000Z', actor: 'you', type, payload }) + '\n',
  )
}

const boardEvents = (repo: string) => readJsonl<BoardEvent>(join(repo, '.werk', 'board.jsonl'))
const boardOf = (repo: string) => foldBoard(boardEvents(repo))
const pipelineOf = (repo: string) => readPipeline(join(repo, '.werk', 'pipeline.jsonl'))
/** The passes, folded back from the pipeline log (#ms-store). Each gate's own record is
 *  untyped in a pass, so a test reads it the way it reads any JSON line. */
const passesOf = (repo: string): Array<PassFacts & Record<string, any>> => foldPasses(pipelineOf(repo))

describe('the builder loop (#build-run-only: started only by a run)', () => {
  test('builds a ticket in fresh passes until green, then moves it to merging', async () => {
    const { repo, id } = setup()
    const fake = judged([
      { match: 'You are pass 1 of', result: 'started' },
      { match: 'You are pass 2 of', files: { 'done.txt': 'ok\n' } },
    ])
    const r = await buildTicket(repo, fake, id)
    // Two builder sessions, a grader beside the checks in each pass, and one review of the green
    // candidate, at the fake's 0.01 each.
    expect(r).toMatchObject({
      result: 'green',
      passes: 2,
      branch: 'werk-build/B1',
      obligation: 'build-B1',
      costUsd: expect.closeTo(0.05, 5),
    })

    const types = boardEvents(repo)
      .slice(2)
      .map((e) => [
        e.type,
        (e.payload as { to?: string; green?: boolean; result?: string }).to ??
          (e.payload as { green?: boolean }).green ??
          (e.payload as { result?: string }).result,
      ])
    expect(types).toEqual([
      ['ticket.obligation', undefined],
      ['ticket.moved', 'building'],
      ['ticket.build.started', undefined],
      ['ticket.pass', false],
      ['ticket.pass', true],
      ['ticket.build.ended', 'green'],
      ['ticket.moved', 'merging'],
    ])
    // #pipe-builder-running-loop: the start names the process of the loop that runs the
    // session, which is the process that ran this build.
    const started = boardEvents(repo).find((e) => e.type === 'ticket.build.started')!
    expect(typeof (started.payload as { pid?: number }).pid).toBe('number')
    const t = boardOf(repo).tickets.get(id)!
    expect(t).toMatchObject({ column: 'merging', passes: 2, lastEnd: 'green', live: false, log: '.werk/runs/B1/live.jsonl' })

    // The base is the tip of the main line; the ticket branch is kept on top of it, and the
    // main line itself does not move until a merge.
    expect(r.base).toBe(git(repo, 'rev-parse', 'main'))
    // Pass 1 changed nothing, so it left no commit (#build-commits-loop): one commit on top.
    expect(git(repo, 'rev-parse', 'main')).toBe(git(repo, 'rev-parse', 'werk-build/B1~1'))
    expect(git(repo, 'show', 'werk-build/B1:done.txt')).toBe('ok')
    expect(git(repo, 'worktree', 'list').split('\n')).toHaveLength(1)

    // Every session's events go to the live file the board tails, tagged with the session.
    const live = readJsonl(join(repo, '.werk', 'runs', 'B1', 'live.jsonl'))
    expect(new Set(live.map((e) => e.werk_session))).toEqual(new Set(['pass-1', 'pass-2', 'grade-1', 'grade-2', 'review-2']))
    // #pipe-builder-running: each line carries its time.
    expect(live.every((e) => typeof (e.timestamp ?? e.at) === 'string')).toBe(true)
    // Each session's prompt is kept beside its transcript, so a pass can be read back later.
    expect(readFileSync(join(repo, '.werk', 'runs', 'B1', 'pass-2.prompt.md'), 'utf8')).toContain('You are pass 2 of')
    expect(passesOf(repo).map((x) => x.failure)).toEqual(['check', undefined])
    // #how-agent-role: every launch carries its role. #pipe-judge-read-only: only
    // the judges run with a fixed, read-only tool set.
    const calls = fake.calls()
    expect(calls.filter((c) => c.role === 'builder')).toHaveLength(2)
    expect(calls.filter((c) => c.role === 'grader')).toHaveLength(2)
    // #build-review-final: one reviewer, on the green candidate only.
    expect(calls.filter((c) => c.role?.startsWith('reviewer')).map((c) => c.role)).toEqual(['reviewer'])
    expect(calls.every((c) => c.argv.includes('--restricted') === (c.role !== 'builder'))).toBe(true)
  })

  test('the builder gets its ticket once, and the skill invocation after it takes none of it as argument (#build-implement)', async () => {
    const { repo, id } = setup()
    const fake = judged([{ match: 'You are pass 1 of', files: { 'done.txt': '' } }])
    await buildTicket(repo, fake, id)
    const builder = fake.calls().find((c) => c.role === 'builder')!
    expect(builder.blocks).toEqual([expect.stringContaining('## Ticket: List'), '/implement the ticket in this message'])
    expect(builder.prompt.split('## Ticket: List')).toHaveLength(2)
  })

  test('the brief holds the ticket, its stories, the card closure, the rejected options and the last failure', async () => {
    const { repo, id } = setup()
    const fake = judged([{ match: 'You are pass 1 of' }, { match: 'You are pass 2 of', files: { 'done.txt': '' } }])
    await buildTicket(repo, fake, id)
    const [first, second] = fake
      .calls()
      .map((c) => c.prompt)
      .filter((p) => p.includes('You are pass'))
    expect(first).toContain('List, end to end.')
    expect(first).toContain('- It works')
    expect(first).toContain('2. As a user, I want to add an item, so that it is kept.')
    expect(first).not.toContain('1. As a user, I want to see the list')
    expect(first).toContain('Kid body.')
    expect(first).toContain('Base body.')
    expect(first).toContain('Keep it in memory — rejected because it is lost on restart')
    expect(first).toContain('This build has a card obligation, `build-B1`.')
    expect(first).toContain(`werk decide ${id} --question`)
    // A pipeline prompt is generic: no werk card ids that a builder could mistake for its own.
    expect(first).not.toMatch(/#(st|lp|werk)-/)
    expect(second).not.toContain('You are the grader')
    expect(second).toContain('Command: `make test` (exit 2)')
    expect(second).toContain('done.txt is missing')
    // The next pass gets the file that holds the whole output of the red check.
    const file = second!.match(/Full output: `([^`]*check-1-1\.txt)`/)![1]!
    expect(readFileSync(file, 'utf8')).toContain('done.txt is missing')
  })

  test('a red pass records its gate and whether the check passed on a rerun; the next pass records the cause it names on the board (#ms-fail, #build-dispute-builder-names-cause-last)', async () => {
    const { repo, id } = setup()
    const fake = judged([
      { match: 'You are pass 1 of', result: 'started' },
      {
        match: 'You are pass 2 of',
        files: { 'done.txt': '' },
        sh: [`werk ticket cause ${id} builder-error --reason "the first pass never wrote the file"`],
        // A cause line in the answer text is no record: only the board event counts.
        result: 'Added it.\nCAUSE OF THE LAST FAILURE: test-wrong — ignored',
      },
    ])
    await buildTicket(repo, fake, id)
    const [first, second] = passesOf(repo)
    expect(first).toMatchObject({ cap: 5, green: false, gate: { gate: 'check', name: 'make test' } })
    expect(first.flakyChecks).toBeUndefined()
    expect(first.causeOfLast).toBeUndefined()
    expect(second).toMatchObject({ green: true, causeOfLast: { cause: 'builder-error', why: 'the first pass never wrote the file' } })
    expect(second.gate).toBeUndefined()

    // The report reads the same records back: one fail, by a builder error.
    const report = await runCli(repo, fake, ['fails', '--json'])
    expect(JSON.parse(report.stdout)).toMatchObject({
      builds: 1,
      passes: 2,
      byGate: [{ key: 'check: make test', total: 1, causes: { 'builder-error': 1 } }],
    })
  })

  test('a test the builder runs sees no map and no board, and a board write from it never reaches the board (#build-session-werk, #build-session-board)', async () => {
    const { repo, id } = setup()
    const env = join(mkdtempSync(join(tmpdir(), 'werk-builder-env-')), 'env.txt')
    const fake = judged([
      { match: 'You are pass 1 of', result: 'started' },
      {
        match: 'You are pass 2 of',
        files: { 'done.txt': '' },
        sh: [
          // What a target's test sees in the builder's shell.
          `env > '${env}'`,
          // A target's test that writes "the board" it finds through werk's default lookup.
          `mkdir -p .werk && echo '{"seq":1,"at":"x","actor":"agent","type":"project.target","payload":{"repo":"/elsewhere"}}' >> .werk/board.jsonl`,
          `werk ticket cause ${id} builder-error --reason "the first pass never wrote the file"`,
        ],
      },
    ])
    const before = boardEvents(repo).length
    await buildTicket(repo, fake, id)
    const seen = readFileSync(env, 'utf8')
    expect(seen).not.toMatch(/^WERK_LOG=/m)
    expect(seen).not.toMatch(/^WERK_BOARD=/m)
    const added = boardEvents(repo).slice(before)
    // The cause the builder named through its own werk command is on the board; the stray line is not.
    expect(added.filter((e) => e.type === 'ticket.cause')).toHaveLength(1)
    expect(added.some((e) => e.type === 'project.target')).toBe(false)
    // seq still counts up by one: no stray line reset it.
    expect(boardEvents(repo).every((e, i) => e.seq === i + 1)).toBe(true)
  })

  test('a check that is red and then green on its rerun does not fail the pass, and the report still counts it flaky (#ms-fail-cause)', async () => {
    const flaky = 'test -f flaky-ran || (touch flaky-ran && false)'
    const { repo, id } = setup({ checks: `- \`${flaky}\`\n- \`make test\`` })
    const fake = judged([{ match: 'You are pass 1 of', files: { 'done.txt': '' } }])
    const r = await buildTicket(repo, fake, id)
    expect(r).toMatchObject({ result: 'green', passes: 1 })
    const [first] = passesOf(repo)
    // The checks after the flaky one ran, and the grader and the review judged the pass.
    expect(first).toMatchObject({
      green: true,
      flakyChecks: [flaky],
      checks: [
        { cmd: flaky, ok: true },
        { cmd: 'make test', ok: true },
      ],
    })
    expect(first.grade).toBeDefined()
    const report = await runCli(repo, fake, ['fails', '--json'])
    expect(JSON.parse(report.stdout)).toMatchObject({ byCause: { 'flaky-check': 1 }, byGate: [{ key: `check: ${flaky}`, total: 1 }] })
  })

  test('every step writes a started and an ended event to the pipeline log, and names its detail file (#ms-store)', async () => {
    const { repo, id } = setup()
    const fake = judged([
      { match: 'You are pass 1 of', result: 'started' },
      { match: 'You are pass 2 of', files: { 'done.txt': '' } },
    ])
    await buildTicket(repo, fake, id)
    const events = pipelineOf(repo)
    expect(events.map((e) => e.seq)).toEqual(events.map((_, i) => i + 1))
    const steps = events
      .map((e) => e.payload as StepRef)
      .map((p, i) => `${events[i].type === 'step.started' ? '+' : '-'}${p.step}${p.pass ? ` ${p.pass}` : ''}${p.name ? ` ${p.name}` : ''}`)
    expect(steps.slice(0, 4)).toEqual(['+build', '+pass 1', '+session 1 pass-1', '-session 1 pass-1'])
    // #build-stages: the checks and the grader of a pass run together, so their order is not
    // fixed. The red pass gets no review (#build-review-final).
    const endOfPass1 = steps.indexOf('-pass 1')
    const sessions1 = ['grade-1'].flatMap((n) => [`+session 1 ${n}`, `-session 1 ${n}`])
    expect(steps.slice(4, endOfPass1).sort()).toEqual(
      [...sessions1, '+check 1 make test', '+check 1 make test', '-check 1 make test', '-check 1 make test'].sort(),
    )
    expect(steps[endOfPass1 + 1]).toBe('+pass 2')
    expect(steps.at(-2)).toBe('-pass 2')
    expect(steps.at(-1)).toBe('-build')
    expect(events[0].payload).toMatchObject({ build: 'B1', ticket: id, cap: 5 })
    expect(events.at(-1)!.payload).toMatchObject({ result: 'green', costUsd: expect.closeTo(0.05, 5) })

    const ends = events.filter((e) => e.type === 'step.ended').map((e) => e.payload as BuildStepEnded)
    // The rerun of the red check is marked, and each check's whole output is a file.
    expect(ends.filter((e) => e.step === 'check').map((e) => [e.pass, e.result, e.rerun ?? false, e.file])).toEqual([
      [1, 'red', false, '.werk/runs/B1/check-1-1.txt'],
      [1, 'red', true, '.werk/runs/B1/check-1-1-rerun.txt'],
      [2, 'ok', false, '.werk/runs/B1/check-2-1.txt'],
    ])
    expect(readFileSync(join(repo, '.werk', 'runs', 'B1', 'check-1-1.txt'), 'utf8')).toContain('done.txt is missing')
    // Each session names its transcript and its cost; a pass costs the sum of its sessions.
    const sessions = ends.filter((e) => e.step === 'session')
    expect(sessions).toHaveLength(5)
    for (const s of sessions) expect(existsSync(join(repo, s.file!))).toBe(true)
    expect(passesOf(repo).map((p) => [p.pass, p.costUsd])).toEqual([
      [1, expect.closeTo(0.02, 5)],
      [2, expect.closeTo(0.03, 5)],
    ])
  })

  test('appends the card obligation to the board before any code, and a card that names it answers it (#build-card-obligation)', async () => {
    const { repo, id } = setup()
    const add = `werk add kid-file --title "Done is a file" --parent kid --who me --obligation build-B1`
    const fake = judged([{ files: { 'done.txt': '' }, sh: [add] }])
    await buildTicket(repo, fake, id)
    const board = boardEvents(repo)
    const created = board.findIndex((e) => e.type === 'ticket.obligation')
    const started = board.findIndex((e) => e.type === 'ticket.build.started')
    expect(created).toBeGreaterThan(-1)
    expect(created).toBeLessThan(started)
    expect(boardOf(repo).tickets.get(id)!.obligations).toMatchObject([{ id: 'build-B1', cites: ['kid'] }])
    // The map log holds no obligation, only the card that answers it.
    const events = readJsonl(join(repo, '.werk', 'log.jsonl'))
    expect(events.some((e) => String(e.type).startsWith('obligation.'))).toBe(false)
    expect(fold(events).answers.get('build-B1')).toEqual(['kid-file'])
  })

  test('a "no new decision" record closes the obligation, and the grader checks the diff against the named cards as advice (#build-card-obligation, #build-unrecorded-advisory)', async () => {
    const { repo, id } = setup()
    const follow = `werk followed build-B1 --cards kid`
    const lines = (unrecorded: number) =>
      JSON.stringify(
        ['criterion-1', 'scope-line', 'unrecorded-decision', 'kid', 'base'].map((card) => ({
          card,
          score: card === 'unrecorded-decision' ? unrecorded : 4,
          gap: card === 'unrecorded-decision' && unrecorded < 4 ? 'picked a file format no named card gives' : '',
        })),
      )
    // Pass 1 records "no new decision" and the grader finds an unrecorded choice: advice only,
    // so the pass is green and the line stays on its record for the digest.
    const fake = judged(
      [{ match: 'You are pass 1 of', files: { 'done.txt': 'ok\n' }, sh: [follow] }],
      [{ match: 'You are the grader', times: 1, result: lines(2) }, JUDGES[1]],
    )
    const r = await buildTicket(repo, fake, id)
    expect(r).toMatchObject({ result: 'green', passes: 1 })
    expect(boardOf(repo).tickets.get(id)!.obligations).toMatchObject([{ id: 'build-B1', followed: ['kid'] }])
    expect(fold(readJsonl(join(repo, '.werk', 'log.jsonl'))).answers.get('build-B1')).toBeUndefined()
    const graders = fake.calls().filter((c) => c.prompt.includes('You are the grader'))
    expect(graders[0]!.prompt).toContain('"unrecorded-decision"')
    expect(graders[0]!.prompt).toContain('## Cards the builder named')
    expect((passesOf(repo)[0] as any).grade.find((l: any) => l.card === 'unrecorded-decision')).toMatchObject({
      score: 2,
      gap: 'picked a file format no named card gives',
    })
  })

  test('a build with no record gets no unrecorded-decision line', async () => {
    const { repo, id } = setup()
    const fake = judged([{ match: 'You are pass 1 of', files: { 'done.txt': 'ok\n' } }])
    await buildTicket(repo, fake, id)
    expect(fake.calls().find((c) => c.prompt.includes('You are the grader'))!.prompt).not.toContain('unrecorded-decision')
  })

  test('a check that could not judge the code costs no pass, and six such passes end the build (#build-router)', async () => {
    const { repo, id } = setup({ checks: '- `exit 127`' })
    const fake = judged([{ result: 'done' }])
    const r = await buildTicket(repo, fake, id, { cap: 1 })
    expect(r).toMatchObject({ result: 'cap', passes: 6 })
    expect(passesOf(repo).map((x) => [x.failureRecord!.class, x.failureRecord!.charged])).toEqual(Array(6).fill(['infra', false]))
    expect(boardOf(repo).tickets.get(id)).toMatchObject({ passes: 6, freePasses: 6 })
  })

  test('the same failure on the same tree gets a fresh pass told so, and then the build stops (#build-router)', async () => {
    const { repo, id } = setup({ checks: '- `false`' })
    const fake = judged([{ result: 'done' }])
    const r = await buildTicket(repo, fake, id, { cap: 5 })
    // Pass 2 repeats pass 1: the fresh rung. Pass 3 repeats again: the stop rung.
    expect(r).toMatchObject({ result: 'cap', passes: 3 })
    expect(passesOf(repo).map((x) => x.rung)).toEqual([undefined, 'fresh', 'stop'])
    const pass3 = fake.calls().find((c) => c.prompt.includes('You are pass 3 of'))!
    expect(pass3.prompt).toContain('ended on the same code tree with the same failure as an earlier pass')
  })

  test('a fresh pass reads every earlier pass of its ticket, the patterns across them, and where their logs are (#build-stateless)', async () => {
    const { repo, id } = setup()
    const fake = judged([
      { match: 'You are pass 1 of', result: 'started' },
      { match: 'You are pass 2 of', files: { 'a.txt': 'a\n' } },
      { match: 'You are pass 3 of', files: { 'done.txt': 'ok\n' } },
    ])
    const r = await buildTicket(repo, fake, id)
    expect(r).toMatchObject({ result: 'green', passes: 3 })
    const [p1, p2, p3] = fake
      .calls()
      .filter((c) => c.role === 'builder')
      .map((c) => c.prompt)
    // Still a fresh agent per pass: the history is in the prompt, not in a kept session.
    expect(p1).not.toContain('## Earlier passes of this ticket')
    expect(p2).toContain('| P1 | red | check `make test` | code, charged |')
    expect(p2).not.toContain('| P2 |')
    expect(p3).toContain('| P1 | red | check `make test` | code, charged |')
    expect(p3).toContain('| P2 | red | check `make test` | code, charged |')
    expect(p3).toContain('- Check `make test` failed 2 passes: P1, P2.')
    // The logs of the build, by absolute path, with the red runs named.
    expect(p3).toContain(
      `- \`${join(realpathSync(repo), '.werk', 'runs', 'B1')}\` — red runs: check-1-1.txt (P1, \`make test\`), check-2-1.txt (P2, \`make test\`); reruns: check-1-1-rerun.txt red`,
    )
    // The history comes before the last failure, which keeps its place at the end.
    expect(p3.indexOf('## Earlier passes of this ticket')).toBeLessThan(p3.indexOf('## Last failure'))
  })

  test('a ticket over the budget line is flagged once and builds on to green (#build-budget-money)', async () => {
    const { repo, id } = setup()
    appendFileSync(
      join(repo, '.werk', 'board.jsonl'),
      JSON.stringify({
        seq: 900,
        at: '2026-10-31T00:00:00Z',
        actor: 'agent',
        type: 'ticket.build.ended',
        payload: { id, loopRun: 'old', result: 'red', costUsd: 25 },
      }) + '\n',
    )
    const r = await buildTicket(repo, judged([{ match: 'You are pass 1 of', result: 'not yet' }, { files: { 'done.txt': '' } }]), id)
    expect(r).toMatchObject({ result: 'green', passes: 2 })
    const flags = readFileSync(join(repo, '.werk', 'board.jsonl'), 'utf8')
      .split('\n')
      .filter((l) => l.includes('"ticket.over-budget"'))
    expect(flags).toHaveLength(1)
    expect(JSON.parse(flags[0]).payload).toMatchObject({ id, pass: 1, lineUsd: 20 })
  })

  test('the money ceiling stops a ticket that spent it, and a move out of a park gives a new budget (#build-budget-money-hard)', async () => {
    const spent = (repo: string, id: string, moves: object[]) =>
      appendFileSync(
        join(repo, '.werk', 'board.jsonl'),
        [{ type: 'ticket.build.ended', payload: { id, loopRun: 'old', result: 'cap', costUsd: 70 } }, ...moves]
          .map((e, i) => JSON.stringify({ seq: 900 + i, at: '2026-10-31T00:00:00Z', actor: 'agent', ...e }))
          .join('\n') + '\n',
      )
    const rules = () => judged([{ match: 'You are pass 1 of', result: 'not yet' }, { files: { 'done.txt': '' } }])
    const over = setup()
    spent(over.repo, over.id, [])
    const r1 = await buildTicket(over.repo, rules(), over.id)
    expect(r1).toMatchObject({ result: 'cap', passes: 1, detail: expect.stringContaining('the money ceiling') })
    const reset = setup()
    spent(reset.repo, reset.id, [
      { type: 'ticket.moved', payload: { id: reset.id, to: 'blocked', reason: 'stuck: cap', check: 'stuck' } },
      { type: 'ticket.moved', payload: { id: reset.id, to: 'ready', reason: 'a person moved it' } },
    ])
    const r2 = await buildTicket(reset.repo, rules(), reset.id)
    expect(r2).toMatchObject({ result: 'green', passes: 2 })
  })

  test('red tests that are red on the base commit too are masked, and the pass goes on to green (#build-baseline)', async () => {
    const { repo, id } = setup({ checks: '- `printf "(fail) old flaky test\\n"; exit 1`' })
    const fake = judged([{ files: { 'done.txt': '' } }])
    const r = await buildTicket(repo, fake, id)
    expect(r).toMatchObject({ result: 'green', passes: 1 })
    expect(passesOf(repo)[0].masked).toEqual(['old flaky test'])
  })

  test('a red static check stops the pass before the checks that run the code and before the grader (#build-stages)', async () => {
    const { repo, id } = setup({ checks: '- `echo typecheck; false`\n- `echo lint`\n- `touch tests-ran`' })
    const fake = judged([{ result: 'done' }])
    const r = await buildTicket(repo, fake, id, { cap: 1 })
    expect(r).toMatchObject({ result: 'cap', passes: 1 })
    const [record] = passesOf(repo)
    expect(record).toMatchObject({ green: false, failure: 'check' })
    // Both static checks ran, and nothing after them.
    expect(record.checks.map((c: { cmd: string; ok: boolean }) => [c.cmd, c.ok])).toEqual([
      ['echo typecheck; false', false],
      ['echo lint', true],
    ])
    expect(fake.calls().some((c) => c.prompt.includes('You are the grader'))).toBe(false)
  })

  test('a red check in stage two does not stop the other checks or the grader (#build-stages)', async () => {
    const { repo, id } = setup({ checks: '- `false`\n- `touch other-ran`' })
    const fake = judged([{ result: 'done' }])
    const r = await buildTicket(repo, fake, id, { cap: 1 })
    expect(r).toMatchObject({ result: 'cap', passes: 1 })
    const [record] = passesOf(repo)
    // The checks of stage two all ran, and the grader ran beside them.
    expect(record.checks.map((c: { cmd: string; ok: boolean }) => [c.cmd, c.ok])).toEqual([
      ['false', false],
      ['touch other-ran', true],
    ])
    expect(fake.calls().some((c) => c.prompt.includes('You are the grader'))).toBe(true)
  })

  test('builds on what the main line holds, not on uncommitted files (#build-merge)', async () => {
    const { repo, id } = setup()
    await Bun.write(join(repo, 'done.txt'), 'from an earlier ticket\n')
    git(repo, 'add', 'done.txt')
    git(repo, 'commit', '-q', '-m', 'earlier ticket')
    // An uncommitted file in the checkout never reaches the build.
    await Bun.write(join(repo, 'scratch.txt'), 'not committed\n')
    const fake = judged([{ result: 'nothing to do' }])
    const r = await buildTicket(repo, fake, id)
    expect(r).toMatchObject({ result: 'green', passes: 1, base: git(repo, 'rev-parse', 'main') })
    expect(git(repo, 'ls-tree', '--name-only', 'werk-build/B1')).not.toContain('scratch.txt')
  })

  test('refuses before any event or agent call when there is no main line (#werk-base-branch)', async () => {
    const { repo, id } = setup()
    git(repo, 'branch', '-m', 'main', 'trunk')
    const fake = fakeClaude([])
    const r = await buildTicket(repo, fake, id)
    expect(r).toMatchObject({ result: 'refused', passes: 0, error: 'no main line branch main' })
    expect(boardEvents(repo)).toHaveLength(2)
    expect(boardEvents(repo).some((e) => e.type === 'ticket.obligation')).toBe(false)
    expect(fake.calls()).toHaveLength(0)
    expect(git(repo, 'branch', '--format=%(refname:short)')).toBe('trunk')
  })

  test('refuses a blocked ticket before any event or agent call', async () => {
    const { repo } = setup()
    const blocked = planTicket(repo, { num: '02', text: ticket({ title: 'Later', cites: 'root', stories: '1' }), blockedBy: ['r1/01'] })
    const fake = fakeClaude([])
    const before = boardEvents(repo).length
    const r = await buildTicket(repo, fake, blocked)
    expect(r.result).toBe('refused')
    expect(r.error).toContain('blocked by r1/01')
    expect(boardEvents(repo)).toHaveLength(before)
    expect(fake.calls()).toHaveLength(0)
  })

  describe('refused before any event or agent call', () => {
    const refused = async (repo: string, id: string, why: string) => {
      const fake = fakeClaude([])
      const board = boardEvents(repo).length
      const log = readJsonl(join(repo, '.werk', 'log.jsonl')).length
      const r = await buildTicket(repo, fake, id)
      expect(r).toMatchObject({ result: 'refused', passes: 0, costUsd: 0 })
      expect(r.error).toContain(why)
      expect(boardEvents(repo)).toHaveLength(board)
      // No card obligation either, and the log is untouched.
      expect(readJsonl(join(repo, '.werk', 'log.jsonl'))).toHaveLength(log)
      expect(fake.calls()).toHaveLength(0)
      expect(git(repo, 'branch', '--format=%(refname:short)')).toBe('main')
    }

    test('an archived ticket', async () => {
      const { repo, id } = setup()
      appendBoard(repo, 'ticket.archived', { id })
      await refused(repo, id, `ticket "${id}" is archived`)
    })

    test('a ticket in a column other than ready or building', async () => {
      const { repo, id } = setup()
      appendBoard(repo, 'ticket.moved', { id, to: 'building' })
      appendBoard(repo, 'ticket.moved', { id, to: 'merging' })
      await refused(repo, id, `ticket "${id}" is in merging, not ready or building`)
    })

    test('a ticket whose file is gone', async () => {
      const { repo, id } = setup()
      rmSync(join(repo, '.werk', 'tickets', 'r1', '01.md'))
      await refused(repo, id, 'no ticket file at .werk/tickets/r1/01.md')
    })
  })

  test('the worktree is removed on the error path too', async () => {
    const { repo, id } = setup()
    // A directory where the first check's output goes makes its write throw, after the
    // worktree exists and a pass has run in it.
    mkdirSync(join(repo, '.werk', 'runs', 'B1', 'check-1-1.txt'), { recursive: true })
    const tmp = mkdtempSync(join(tmpdir(), 'werk-build-tmp-'))
    const fake = judged([{ files: { 'done.txt': '' } }])
    const r = await buildTicket(repo, fake, id, { env: { TMPDIR: tmp } })
    expect(r).toMatchObject({ result: 'error', branch: 'werk-build/B1', error: expect.stringContaining('EISDIR') })
    expect(fake.calls().some((c) => c.prompt.includes('You are pass 1'))).toBe(true)
    expect(git(repo, 'worktree', 'list').split('\n')).toHaveLength(1)
    expect(readdirSync(tmp).filter((f) => f.startsWith('werk-build-wt-'))).toEqual([])
    expect(boardOf(repo).tickets.get(id)).toMatchObject({ lastEnd: 'error', live: false })
  })

  test('a sent-back ticket whose old branch is not on the main line starts fresh from the main line', async () => {
    const { repo, id } = setup()
    // The main line has moved on since the old branch was cut: the old work is not on top of it.
    git(repo, 'branch', 'old-work')
    git(repo, 'checkout', '-q', 'old-work')
    writeFileSync(join(repo, 'old.txt'), 'old\n')
    git(repo, 'add', 'old.txt')
    git(repo, 'commit', '-q', '-m', 'old work')
    git(repo, 'checkout', '-q', 'main')
    writeFileSync(join(repo, 'later.txt'), 'later\n')
    git(repo, 'add', 'later.txt')
    git(repo, 'commit', '-q', '-m', 'a later merge')
    const fake = judged([{ files: { 'done.txt': '' } }])
    const PATH = process.env.PATH
    process.env.PATH = `${fake.bin}:${PATH}`
    process.env.FAKE_CLAUDE_SCRIPT = fake.script
    try {
      const g = fold(readJsonl(join(repo, '.werk', 'log.jsonl')))
      const r = await build(repo, g, id, {
        cap: 1,
        passTimeoutMs: 20_000,
        silenceMs: 5000,
        loopRun: 'B2',
        startFrom: 'old-work',
        logPath: join(repo, '.werk', 'log.jsonl'),
        boardPath: join(repo, '.werk', 'board.jsonl'),
      })
      expect(r).toMatchObject({ result: 'green', passes: 1, base: git(repo, 'rev-parse', 'main') })
    } finally {
      process.env.PATH = PATH
      delete process.env.FAKE_CLAUDE_SCRIPT
    }
    expect(git(repo, 'rev-parse', 'werk-build/B2~1')).toBe(git(repo, 'rev-parse', 'main'))
    expect(git(repo, 'ls-tree', '--name-only', 'werk-build/B2')).not.toContain('old.txt')
    const pass1 = fake.calls().find((c) => c.prompt.includes('You are pass 1'))!
    expect(pass1.prompt).toContain('You are the first pass. Nothing has been done yet.')
  })

  test('a sent-back ticket whose old branch sits on the main line resumes from that work', async () => {
    const { repo, id } = setup()
    writeFileSync(join(repo, 'run.txt'), 'run\n')
    git(repo, 'add', 'run.txt')
    git(repo, 'commit', '-q', '-m', 'an earlier merge')
    git(repo, 'checkout', '-q', '-b', 'old-work')
    writeFileSync(join(repo, 'old.txt'), 'old\n')
    git(repo, 'add', 'old.txt')
    git(repo, 'commit', '-q', '-m', 'old work')
    git(repo, 'checkout', '-q', 'main')
    const fake = judged([{ files: { 'done.txt': '' } }])
    const PATH = process.env.PATH
    process.env.PATH = `${fake.bin}:${PATH}`
    process.env.FAKE_CLAUDE_SCRIPT = fake.script
    try {
      const g = fold(readJsonl(join(repo, '.werk', 'log.jsonl')))
      const r = await build(repo, g, id, {
        cap: 1,
        passTimeoutMs: 20_000,
        silenceMs: 5000,
        loopRun: 'B2',
        startFrom: 'old-work',
        logPath: join(repo, '.werk', 'log.jsonl'),
        boardPath: join(repo, '.werk', 'board.jsonl'),
      })
      expect(r).toMatchObject({ result: 'green', passes: 1, base: git(repo, 'rev-parse', 'main') })
    } finally {
      process.env.PATH = PATH
      delete process.env.FAKE_CLAUDE_SCRIPT
    }
    expect(git(repo, 'rev-parse', 'werk-build/B2~1')).toBe(git(repo, 'rev-parse', 'old-work'))
    expect(git(repo, 'ls-tree', '--name-only', 'werk-build/B2')).toContain('old.txt')
    const pass1 = fake.calls().find((c) => c.prompt.includes('You are pass 1'))!
    expect(pass1.prompt).not.toContain('You are the first pass.')
    expect(pass1.prompt).toContain('Earlier passes worked on this ticket.')
  })

  /** A ticket whose branch `old-work` and the main line both changed the same line of list.txt. */
  function sentBack(o: { checks?: string; makefile?: string } = {}) {
    const { repo, id } = setup({ checks: o.checks })
    writeFileSync(join(repo, 'list.txt'), 'a\n')
    if (o.makefile) writeFileSync(join(repo, 'Makefile'), o.makefile)
    git(repo, 'add', '-A', '--', 'list.txt', 'Makefile')
    git(repo, 'commit', '-q', '-m', 'the list')
    git(repo, 'checkout', '-q', '-b', 'old-work')
    writeFileSync(join(repo, 'list.txt'), 'old\n')
    writeFileSync(join(repo, 'done.txt'), '')
    git(repo, 'add', 'list.txt', 'done.txt')
    git(repo, 'commit', '-q', '-m', 'feat: the old work')
    git(repo, 'checkout', '-q', 'main')
    writeFileSync(join(repo, 'list.txt'), 'main\n')
    git(repo, 'commit', '-q', '-am', 'feat: another ticket merged first')
    const lastFailure = {
      kind: 'merge' as const,
      cmd: 'git merge old-work',
      code: 1,
      tail: 'CONFLICT (content): Merge conflict in list.txt',
      conflict: true,
    }
    return { repo, id, o: { resolveFrom: 'old-work', lastFailure } }
  }
  const settles = (text: string) => [`printf '${text}' > list.txt`, 'git add list.txt']

  describe('the resolve session of a merge conflict (#build-conflict-agent)', () => {
    test('settles a sent-back conflict in a pass with no builder and no new review, and the checks and the grader judge it', async () => {
      const { repo, id, o } = sentBack()
      const fake = judged([{ role: 'resolver', sh: settles('a\\nmain\\nold\\n') }])
      const r = await buildTicket(repo, fake, id, o)
      expect(r).toMatchObject({ result: 'green', passes: 1 })
      // Both sides, merged and committed on the branch.
      expect(git(repo, 'show', 'werk-build/B1:list.txt')).toBe('a\nmain\nold')
      expect(git(repo, 'merge-base', '--is-ancestor', 'main', 'werk-build/B1')).toBe('')
      expect(git(repo, 'merge-base', '--is-ancestor', 'old-work', 'werk-build/B1')).toBe('')

      const calls = fake.calls()
      expect(calls.map((c) => c.role).sort()).toEqual(['grader', 'resolver'])
      const resolver = calls.find((c) => c.role === 'resolver')!
      expect(resolver.argv.join(' ')).toContain('--model claude-haiku-5-5')
      expect(resolver.prompt).toContain('- list.txt')
      expect(resolver.prompt).toContain('feat: the old work')
      expect(resolver.prompt).toContain('feat: another ticket merged first')
      const [pass] = passesOf(repo)
      expect(pass).toMatchObject({ green: true, resolve: { ok: true, files: ['list.txt'] } })
      expect(pass.checks).toMatchObject([{ cmd: 'make test', ok: true }])
    })

    test('gets the red static check once, in the same session, and settles on the second try', async () => {
      const makefile = 'test:\n\t@test -f done.txt\ntypecheck:\n\t@! grep BAD list.txt\nlint:\n\t@true\n'
      const { repo, id, o } = sentBack({ checks: '- `make test`\n- `make typecheck`', makefile })
      const fake = judged([
        { role: 'resolver', times: 1, sh: settles('a\\nBAD\\n') },
        // A continued session reports the cost of both tries together.
        { role: 'resolver', sh: settles('a\\nmain\\nold\\n'), costUsd: 0.03 },
      ])
      const r = await buildTicket(repo, fake, id, o)
      expect(r).toMatchObject({ result: 'green', passes: 1 })
      const [first, second] = fake.calls().filter((c) => c.role === 'resolver')
      expect(first.argv).not.toContain('--resume')
      expect(second.argv[second.argv.indexOf('--resume') + 1]).toBe('fake-2-1')
      expect(second.prompt).toContain('`make typecheck` is red')
      expect(second.prompt).toContain('BAD')
      expect(git(repo, 'show', 'werk-build/B1:list.txt')).toBe('a\nmain\nold')
      expect(passesOf(repo)[0].resolve.checks).toMatchObject([{ cmd: 'make typecheck', ok: true }])
      const ended = pipelineOf(repo).filter((e) => e.type === 'step.ended' && (e.payload as any).name === 'resolve-1-again')
      expect((ended[0].payload as any).costUsd).toBeCloseTo(0.02, 5)
    })

    test('a ticket back for a red check gets the builder after the session, on the settled merge (#build-merge-red)', async () => {
      const { repo, id, o } = sentBack()
      const lastFailure = { kind: 'merge' as const, cmd: 'make test', code: 2, tail: 'red on the merged tree' }
      const fake = judged([
        { role: 'resolver', sh: settles('a\\nmain\\nold\\n') },
        { role: 'builder', files: { 'fix.txt': 'fixed\n' } },
      ])
      const r = await buildTicket(repo, fake, id, { ...o, lastFailure })
      expect(r).toMatchObject({ result: 'green', passes: 1 })
      const build = fake.calls().find((c) => c.role === 'builder')!
      expect(build.prompt).toContain('a check failed on the tree')
      expect(build.prompt).toContain('red on the merged tree')
      expect(build.prompt).toContain('## Merge conflicts a resolve session settled')
      expect(build.prompt).not.toContain('Git left conflict markers')
      expect(git(repo, 'show', 'werk-build/B1:list.txt')).toBe('a\nmain\nold')
      expect(git(repo, 'show', 'werk-build/B1:fix.txt')).toBe('fixed')
    })

    test('a sent-back ticket whose merged tree does not install goes to the builder, not to an error (#build-merge-red)', async () => {
      const { repo, id } = setup()
      git(repo, 'branch', 'old-work')
      // The main line now holds a dependency that its lock file does not.
      writeFileSync(join(repo, 'package.json'), '{"name":"a","private":true,"dependencies":{"gone":"file:./gone"}}\n')
      git(repo, 'add', 'package.json')
      git(repo, 'commit', '-q', '-m', 'a manifest that does not install')
      const fake = judged([{ role: 'builder', files: { 'done.txt': '', 'package.json': '{"name":"a","private":true}\n' } }])
      const lastFailure = { kind: 'merge' as const, cmd: 'bun install --frozen-lockfile', code: 1, tail: 'no install' }
      const r = await buildTicket(repo, fake, id, { resolveFrom: 'old-work', lastFailure, cap: 1 })
      expect(r).toMatchObject({ result: 'green', passes: 1 })
    })

    test('leaves the builder the conflict as git left it, with the reason, when it cannot settle it (#build-conflict)', async () => {
      const { repo, id, o } = sentBack()
      const seen = join(mkdtempSync(join(tmpdir(), 'werk-seen-')), 'list.txt')
      const fake = judged([
        { role: 'resolver', sh: ['echo half > list.txt', 'echo stray > stray.txt'], result: 'Both cannot hold: two names.' },
        { role: 'builder', sh: [`cp list.txt '${seen}'`, "printf 'a\\nmain\\nold\\n' > list.txt"] },
      ])
      const r = await buildTicket(repo, fake, id, { ...o, cap: 1 })
      expect(r).toMatchObject({ result: 'green', passes: 1 })
      // Two tries, then the builder, in the same pass. The builder reads git's own markers.
      expect(fake.calls().filter((c) => c.role === 'resolver')).toHaveLength(2)
      expect(readFileSync(seen, 'utf8')).toContain('<<<<<<< ')
      expect(git(repo, 'ls-tree', '--name-only', 'werk-build/B1')).not.toContain('stray.txt')
      expect(git(repo, 'show', 'werk-build/B1:list.txt')).toBe('a\nmain\nold')
      const build = fake.calls().find((c) => c.role === 'builder')!
      expect(build.prompt).toContain('- list.txt')
      expect(build.prompt).toContain('did not settle it')
      expect(build.prompt).toContain('Both cannot hold: two names.')
      expect(passesOf(repo)[0]).toMatchObject({ green: true, resolve: { ok: false } })
      // The builder did the work, so the review reads it.
      expect(fake.calls().some((c) => c.role === 'reviewer')).toBe(true)
    })

    test('a settled merge that fails a check goes to the builder, which is told where to look', async () => {
      const makefile = 'test:\n\t@grep -q ticket list.txt || (echo "the ticket line is gone" && exit 1)\n'
      const { repo, id, o } = sentBack({ makefile })
      const fake = judged([
        { role: 'resolver', sh: settles('a\\nmain\\n') },
        { role: 'builder', sh: ["printf 'a\\nmain\\nticket\\n' > list.txt"] },
      ])
      const r = await buildTicket(repo, fake, id, o)
      expect(r).toMatchObject({ result: 'green', passes: 2 })
      expect(passesOf(repo).map((p) => p.failure)).toEqual(['check', undefined])
      const build = fake.calls().find((c) => c.role === 'builder')!
      expect(build.prompt).toContain('You are pass 2 of')
      expect(build.prompt).toContain('## Merge conflicts a resolve session settled')
      expect(build.prompt).toContain('the ticket line is gone')
    })
  })

  test('the builder and the grader are told about a soft order, from the board as it is (#plan-tickets-review-order)', async () => {
    const { repo, id } = setup()
    appendBoard(repo, 'ticket.planned', { id: 'r1/02', run: 'r1', file: 'f', title: 'The edit verb', blockedBy: [] })
    appendBoard(repo, 'ticket.planned', { id, run: 'r1', file: '.werk/tickets/r1/01.md', title: '01', blockedBy: [], after: ['r1/02'] })
    const fake = judged([{ role: 'builder', files: { 'done.txt': '' } }])
    expect(await buildTicket(repo, fake, id)).toMatchObject({ result: 'green', passes: 1 })
    const line = '- Ticket r1/02 "The edit verb" builds what this ticket uses, and is not merged. Build only what this ticket needs.'
    for (const role of ['builder', 'grader']) expect(fake.calls().find((c) => c.role === role)!.prompt).toContain(line)
  })

  test('after a conflict the resolve session cannot settle, the build keeps its old branch, merges the main line into it, and the builder resolves the files git names (#build-conflict)', async () => {
    const { repo, id } = setup()
    writeFileSync(join(repo, 'list.txt'), 'a\n')
    git(repo, 'add', 'list.txt')
    git(repo, 'commit', '-q', '-m', 'the list')
    git(repo, 'checkout', '-q', '-b', 'old-work')
    writeFileSync(join(repo, 'list.txt'), 'old\n')
    git(repo, 'commit', '-q', '-am', 'old work')
    git(repo, 'checkout', '-q', 'main')
    writeFileSync(join(repo, 'list.txt'), 'main\n')
    git(repo, 'commit', '-q', '-am', 'another ticket merged first')
    const fake = judged([{ role: 'resolver', result: 'cannot' }, { files: { 'done.txt': '', 'list.txt': 'a\nmain\nold\n' } }])
    const PATH = process.env.PATH
    process.env.PATH = `${fake.bin}:${PATH}`
    process.env.FAKE_CLAUDE_SCRIPT = fake.script
    try {
      const g = fold(readJsonl(join(repo, '.werk', 'log.jsonl')))
      const r = await build(repo, g, id, {
        cap: 1,
        passTimeoutMs: 20_000,
        silenceMs: 5000,
        loopRun: 'B2',
        resolveFrom: 'old-work',
        lastFailure: {
          kind: 'merge',
          cmd: 'git merge old-work',
          code: 1,
          tail: 'CONFLICT (content): Merge conflict in list.txt',
          conflict: true,
        },
        logPath: join(repo, '.werk', 'log.jsonl'),
        boardPath: join(repo, '.werk', 'board.jsonl'),
      })
      expect(r).toMatchObject({ result: 'green', passes: 1 })
    } finally {
      process.env.PATH = PATH
      delete process.env.FAKE_CLAUDE_SCRIPT
    }
    // The new branch holds the old work and the main line, so the merge queue can take it.
    expect(git(repo, 'show', 'werk-build/B2:list.txt')).toBe('a\nmain\nold')
    expect(git(repo, 'merge-base', '--is-ancestor', 'main', 'werk-build/B2')).toBe('')
    expect(git(repo, 'merge-base', '--is-ancestor', 'old-work', 'werk-build/B2')).toBe('')
    const pass1 = fake.calls().find((c) => c.prompt.includes('You are pass 1'))!
    expect(pass1.prompt).toContain('Earlier passes worked on this ticket.')
    expect(pass1.prompt).toContain('the earlier work is still here')
    expect(pass1.prompt).toContain('- list.txt')
  })

  test('a conflict in the package manifest reaches the builder, and the install waits until it is resolved (#build-conflict, #build-tree-install)', async () => {
    const { repo, id } = setup()
    writeFileSync(join(repo, 'package.json'), '{"name":"a","private":true}\n')
    git(repo, 'add', 'package.json')
    git(repo, 'commit', '-q', '-m', 'the manifest')
    git(repo, 'checkout', '-q', '-b', 'old-work')
    writeFileSync(join(repo, 'package.json'), '{"name":"old","private":true}\n')
    git(repo, 'commit', '-q', '-am', 'old work')
    git(repo, 'checkout', '-q', 'main')
    writeFileSync(join(repo, 'package.json'), '{"name":"main","private":true}\n')
    git(repo, 'commit', '-q', '-am', 'another ticket merged first')
    const fake = judged([
      { role: 'resolver', result: 'cannot' },
      { files: { 'done.txt': '', 'package.json': '{"name":"both","private":true}\n' } },
    ])
    const PATH = process.env.PATH
    process.env.PATH = `${fake.bin}:${PATH}`
    process.env.FAKE_CLAUDE_SCRIPT = fake.script
    try {
      const g = fold(readJsonl(join(repo, '.werk', 'log.jsonl')))
      const r = await build(repo, g, id, {
        cap: 1,
        passTimeoutMs: 20_000,
        silenceMs: 5000,
        loopRun: 'B2',
        resolveFrom: 'old-work',
        lastFailure: {
          kind: 'merge',
          cmd: 'git merge old-work',
          code: 1,
          tail: 'CONFLICT (content): Merge conflict in package.json',
          conflict: true,
        },
        logPath: join(repo, '.werk', 'log.jsonl'),
        boardPath: join(repo, '.werk', 'board.jsonl'),
      })
      expect(r).toMatchObject({ result: 'green', passes: 1 })
    } finally {
      process.env.PATH = PATH
      delete process.env.FAKE_CLAUDE_SCRIPT
    }
    const pass1 = fake.calls().find((c) => c.prompt.includes('You are pass 1'))!
    expect(pass1.prompt).toContain('- package.json')
    expect(git(repo, 'show', 'werk-build/B2:package.json')).toBe('{"name":"both","private":true}')
  })

  test('a manifest the builder leaves unparseable fails the pass on the install, and the build does not break', async () => {
    const { repo, id } = setup()
    writeFileSync(join(repo, 'package.json'), '{"name":"a","private":true}\n')
    git(repo, 'add', 'package.json')
    git(repo, 'commit', '-q', '-m', 'the manifest')
    const fake = judged([{ files: { 'done.txt': '', 'package.json': '{\n<<<<<<< HEAD\n' } }])
    const r = await buildTicket(repo, fake, id, { cap: 1 })
    expect(r).toMatchObject({ result: 'cap', passes: 1 })
    const [first] = passesOf(repo)
    expect(first).toMatchObject({ green: false, failure: 'check' })
  })

  describe("the main line's tip goes into the branch before the checks (#build-tip-in)", () => {
    /** A check that fails twice, the rerun included. On its first run it commits to the main
     *  line the way another ticket's merge would: the file in its argument gets the line "main". */
    const MOVER = [
      'set -e',
      'top=$(cd "$(git rev-parse --git-common-dir)/.." && pwd)',
      'if [ ! -f .a ]; then',
      '  touch .a',
      '  printf "a\\nmain\\n" > "$top/$1"',
      '  git -C "$top" add "$1"',
      '  git -C "$top" commit -q -m "another ticket merged first"',
      '  exit 1',
      'elif [ ! -f .b ]; then',
      '  touch .b',
      '  exit 1',
      'fi',
      '',
    ].join('\n')

    function movingRepo(file: string) {
      const { repo, id } = setup({ checks: `- \`sh move-main.sh ${file}\`` })
      writeFileSync(join(repo, 'list.txt'), 'a\n')
      writeFileSync(join(repo, 'move-main.sh'), MOVER)
      git(repo, 'add', 'list.txt', 'move-main.sh')
      git(repo, 'commit', '-q', '-m', 'the list and the mover')
      return { repo, id }
    }

    test('a clean merge puts the tip into the branch, and the next pass checks the merged tree', async () => {
      const { repo, id } = movingRepo('other.txt')
      const fake = judged([{ files: { 'done.txt': '' } }])
      const r = await buildTicket(repo, fake, id, { cap: 3 })
      expect(r).toMatchObject({ result: 'green', passes: 2 })
      // The branch holds the main line's new commit, so the merge queue has nothing to merge.
      expect(git(repo, 'merge-base', '--is-ancestor', 'main', 'werk-build/B1')).toBe('')
      expect(git(repo, 'show', 'werk-build/B1:other.txt')).toBe('a\nmain')
      const [first, second] = passesOf(repo)
      expect(first.green).toBe(false)
      expect(second.green).toBe(true)
    })

    test('a clash the resolve session cannot settle is the next pass to resolve, and it costs no pass of the cap', async () => {
      const { repo, id } = movingRepo('list.txt')
      const fake = judged([
        { role: 'resolver', result: 'cannot' },
        { match: 'You are pass 3 of', files: { 'done.txt': '', 'list.txt': 'a\nmain\nticket\n' } },
        // The ticket rewrites the line the main line kept: a real clash.
        { files: { 'done.txt': '', 'list.txt': 'ticket\n' } },
      ])
      // Cap 2: the red checks of pass 1 use one pass. Pass 2 ends on the clash and is free.
      const r = await buildTicket(repo, fake, id, { cap: 2 })
      expect(r).toMatchObject({ result: 'green', passes: 3 })
      const [, second, third] = passesOf(repo)
      expect(second).toMatchObject({ green: false, failure: 'merge', gate: { gate: 'merge' } })
      expect(third.green).toBe(true)
      const pass3 = fake.calls().find((c) => c.prompt.includes('You are pass 3 of'))!
      expect(pass3.prompt).toContain('- list.txt')
      expect(pass3.prompt).toContain('did not settle it')
      expect(git(repo, 'show', 'werk-build/B1:list.txt')).toBe('a\nmain\nticket')
      expect(git(repo, 'merge-base', '--is-ancestor', 'main', 'werk-build/B1')).toBe('')
    })

    test('a clash goes to the resolve session in the same pass, and the checks and the review judge the merged tree (#build-conflict-agent)', async () => {
      const { repo, id } = movingRepo('list.txt')
      const fake = judged([
        { role: 'resolver', sh: ["printf 'a\\nticket\\nmain\\n' > list.txt", 'git add list.txt'] },
        { files: { 'done.txt': '', 'list.txt': 'a\nticket\n' } },
      ])
      const r = await buildTicket(repo, fake, id, { cap: 3 })
      expect(r).toMatchObject({ result: 'green', passes: 2 })
      expect(passesOf(repo).map((p) => p.failure)).toEqual(['check', undefined])
      expect(passesOf(repo)[1].resolve).toMatchObject({ ok: true, files: ['list.txt'] })
      expect(git(repo, 'show', 'werk-build/B1:list.txt')).toBe('a\nticket\nmain')
      expect(git(repo, 'merge-base', '--is-ancestor', 'main', 'werk-build/B1')).toBe('')
      // The builder ran in that pass, so the review reads the candidate.
      expect(fake.calls().some((c) => c.role === 'reviewer')).toBe(true)
    })

    test('a main line that has not moved merges nothing', async () => {
      const { repo, id } = setup()
      const fake = judged([{ files: { 'done.txt': '' } }])
      const r = await buildTicket(repo, fake, id)
      expect(r).toMatchObject({ result: 'green', passes: 1 })
      expect(git(repo, 'log', '--merges', '--oneline', 'werk-build/B1')).toBe('')
    })
  })

  test('a stop of its run ends the build as stopped', async () => {
    const { repo, id } = setup()
    const fake = fakeClaude([{ hangMs: 20_000 }])
    const stop = new AbortController()
    const done = buildTicket(repo, fake, id, { passTimeoutMs: 60_000, silenceMs: 60_000, checkTimeoutMs: 300_000, signal: stop.signal })
    const start = Date.now()
    while (!boardEvents(repo).some((e) => e.type === 'ticket.build.started') && Date.now() - start < 10_000) await Bun.sleep(50)
    await Bun.sleep(300)
    stop.abort()
    const r = await done
    expect(r.result).toBe('stopped')
    expect(Date.now() - start).toBeLessThan(10_000)
    expect(boardOf(repo).tickets.get(id)).toMatchObject({ lastEnd: 'stopped', live: false })
    expect(git(repo, 'worktree', 'list').split('\n')).toHaveLength(1)
  })

  describe('an archive of its own ticket (#build-archive-ends)', () => {
    test('the builder loop ends its own build when its ticket is archived, with no signal from outside', async () => {
      const { repo, id } = setup()
      const fake = fakeClaude([{ hangMs: 20_000 }])
      const done = buildTicket(repo, fake, id, { passTimeoutMs: 60_000, silenceMs: 60_000, checkTimeoutMs: 300_000 })
      const start = Date.now()
      while (!boardEvents(repo).some((e) => e.type === 'ticket.build.started') && Date.now() - start < 10_000) await Bun.sleep(50)
      await Bun.sleep(300)
      appendBoard(repo, 'ticket.archived', { id })
      const r = await done
      // Within about a second, plus the time the agent takes to stop.
      expect(Date.now() - start).toBeLessThan(10_000)
      expect(r.result).toBe('stopped')
      expect(boardOf(repo).tickets.get(id)).toMatchObject({ archived: true, column: 'building', lastEnd: 'stopped', live: false })
      // The branch stays, the worktree goes, and no pass recorded a retry.
      expect(git(repo, 'branch', '--list', 'werk-build/B1')).toContain('werk-build/B1')
      expect(git(repo, 'worktree', 'list').split('\n')).toHaveLength(1)
      expect(boardEvents(repo).some((e) => e.type === 'ticket.moved' && (e.payload as any).to === 'merging')).toBe(false)
    })

    test('an archive that comes during the last pass still stops the build, so the ticket never moves to merging', async () => {
      const { repo, id } = setup()
      // The pass finishes at once; the check holds long enough for the archive to land during it.
      const fake = judged([{ files: { 'done.txt': '' } }])
      const done = buildTicket(repo, fake, id)
      const start = Date.now()
      while (!boardEvents(repo).some((e) => e.type === 'ticket.build.started') && Date.now() - start < 10_000) await Bun.sleep(50)
      appendBoard(repo, 'ticket.archived', { id })
      const r = await done
      expect(boardEvents(repo).some((e) => e.type === 'ticket.moved' && (e.payload as any).to === 'merging')).toBe(false)
      expect(r.result).not.toBe('green')
    })
  })

  describe('the grader (#pipe-grader)', () => {
    test('a low score fails the pass, and its gap is in the next brief', async () => {
      const { repo, id } = setup()
      const low = {
        match: 'You are the grader',
        times: 1,
        result:
          'Here:\n```json\n[{"card": "criterion-1", "score": 4}, {"card": "scope-line", "score": 4}, {"card": "#kid", "score": 2, "built": true, "gap": "kid.ts never writes the file"}, {"card": "base", "score": 4}]\n```',
      }
      const fake = fakeClaude([low, ...JUDGES, { files: { 'done.txt': '' } }])
      const r = await buildTicket(repo, fake, id)
      expect(r).toMatchObject({ result: 'green', passes: 2 })
      const records = passesOf(repo)
      expect(records[0]).toMatchObject({
        green: false,
        failure: 'grade',
        grade: [
          { card: 'criterion-1', score: 4 },
          { card: 'scope-line', score: 4 },
          { card: 'kid', score: 2 },
          { card: 'base', score: 4 },
        ],
      })
      expect(records[1]).toMatchObject({
        green: true,
        grade: [
          { card: 'criterion-1', score: 4 },
          { card: 'scope-line', score: 4 },
          { card: 'kid', score: 4 },
          { card: 'base', score: 4 },
        ],
      })
      const grade = fake.calls().find((c) => c.prompt.includes('You are the grader'))!
      // The ticket's criterion is a delivery line.
      expect(grade.prompt).toContain('- criterion-1: It works')
      expect(grade.prompt).toContain('Kid body.')
      // The ticket cites only kid. base is in its depends_on closure, so it is judged too.
      expect(grade.prompt).toContain('Base body.')
      expect(grade.prompt).toContain('diff --git a/done.txt b/done.txt')
      const pass2 = fake.calls().filter((c) => c.prompt.includes('You are pass 2'))[0]
      expect(pass2.prompt).toContain('#kid, score 2/5: kid.ts never writes the file')
    })

    test('a line the grader leaves out is asked once more, a line still missing judges nothing, and an answer with no JSON fails (#build-judge-reask)', async () => {
      const { repo, id } = setup()
      const fake = fakeClaude([
        {
          match: 'You are the grader',
          times: 1,
          result: JSON.stringify([
            { card: 'criterion-1', score: 4 },
            { card: 'scope-line', score: 4 },
          ]),
        },
        { match: 'Lines your answer left out', times: 1, result: JSON.stringify([{ card: 'kid', score: 2, gap: 'the list is lost' }]) },
        { match: 'You are the grader', times: 1, result: 'looks fine to me' },
        { role: 'reviewer', result: '[]' },
        { files: { 'done.txt': '' } },
      ])
      const r = await buildTicket(repo, fake, id, { cap: 2 })
      expect(r).toMatchObject({ result: 'cap' })
      const records = passesOf(repo)
      expect(records.slice(0, 2).map((x) => x.failure)).toEqual(['grade', 'step'])
      // An answer with no JSON is the judge's defect, not the ticket's: it costs no pass.
      expect(records[1].failureRecord).toMatchObject({ class: 'judge-defect', charged: false })
      // The re-ask answered kid; base stayed missing, so it judged nothing.
      expect((records[0] as any).grade.map((l: any) => l.card)).toEqual(['criterion-1', 'scope-line', 'kid'])
      expect((records[0] as any).gradeUnanswered).toEqual(['base'])
      const again = fake.calls().find((c) => c.prompt.includes('Lines your answer left out'))!
      expect(again.prompt).toContain('had no line for: kid, base')
    })

    const smallGap = (score: number) => ({
      match: 'You are the grader',
      result: JSON.stringify([
        { card: 'criterion-1', score: 4 },
        { card: 'scope-line', score: 4 },
        { card: 'kid', score, built: true, gap: 'an empty list still sends the field' },
        { card: 'base', score: 4 },
      ]),
    })

    test('the next grade gets the gaps of the last one, and the first grade is told to name every gap (#pipe-grader-converge)', async () => {
      const { repo, id } = setup()
      const fake = fakeClaude([{ ...smallGap(2), times: 1 }, ...JUDGES, { files: { 'done.txt': '' } }])
      const r = await buildTicket(repo, fake, id)
      expect(r).toMatchObject({ result: 'green', passes: 2 })
      const [first, second] = fake.calls().filter((c) => c.prompt.includes('You are the grader'))
      expect(first.prompt).toContain('Name every gap you find on a line in this one answer')
      expect(first.prompt).not.toContain('## The earlier grade of this ticket')
      expect(second.prompt).toContain('## The earlier grade of this ticket')
      expect(second.prompt).toContain('- kid (score 2): an empty list still sends the field')
      expect(second.prompt).toContain('Fail a line that passed before only for a regression')
    })

    test('on the last counted pass, a built card with a small gap merges, and a follow-up for the gap waits for the ticket (#build-grade-defer)', async () => {
      const { repo, id } = setup()
      const fake = fakeClaude([smallGap(2), ...JUDGES, { files: { 'done.txt': '' } }])
      const r = await buildTicket(repo, fake, id, { cap: 1 })
      expect(r).toMatchObject({ result: 'green', passes: 1 })
      expect(passesOf(repo)[0]).toMatchObject({ green: true, deferred: ['kid'] })
      // The review still runs on a pass that merges with a deferred gap.
      expect(fake.calls().some((c) => c.role === 'reviewer')).toBe(true)
      const follow = [...boardOf(repo).tickets.values()].find((t) => t.followUpOf === id)!
      expect(follow).toMatchObject({ column: 'blocked', blockedBy: [id] })
      const text = readFileSync(join(repo, follow.file), 'utf8')
      expect(text).toContain('cites: kid')
      expect(text).toContain('- #kid:\n\n  > an empty list still sends the field')
    })

    test('a small gap before the last counted pass still fails the pass', async () => {
      const { repo, id } = setup()
      const fake = fakeClaude([{ ...smallGap(2), times: 1 }, ...JUDGES, { files: { 'done.txt': '' } }])
      const r = await buildTicket(repo, fake, id, { cap: 2 })
      expect(r).toMatchObject({ result: 'green', passes: 2 })
      expect(passesOf(repo).map((p) => p.deferred)).toEqual([undefined, undefined])
      expect([...boardOf(repo).tickets.values()].some((t) => t.followUpOf === id)).toBe(false)
    })

    test('a plain contradiction on the last counted pass still meets the cap', async () => {
      const { repo, id } = setup()
      const fake = fakeClaude([smallGap(1), ...JUDGES, { files: { 'done.txt': '' } }])
      const r = await buildTicket(repo, fake, id, { cap: 1 })
      expect(r).toMatchObject({ result: 'cap', passes: 1 })
      expect([...boardOf(repo).tickets.values()].some((t) => t.followUpOf === id)).toBe(false)
    })

    test('a ticket with no decided cited card is graded on its criteria alone', async () => {
      const repo = makeRepo({ Makefile: MAKEFILE })
      writeLog(repo, [{ id: 'kid', status: 'open' }])
      const id = planTicket(repo, { text: ticket({ title: 'List', cites: 'kid', stories: '1' }), spec: SPEC })
      const fake = judged(
        [{ files: { 'done.txt': '' } }],
        [{ match: 'You are the grader', result: '[{"card": "criterion-1", "score": 5}, {"card": "scope-line", "score": 5}]' }, JUDGES[1]!],
      )
      const r = await buildTicket(repo, fake, id)
      expect(r).toMatchObject({ result: 'green', passes: 1 })
      const grade = fake.calls().find((c) => c.prompt.includes('You are the grader'))!
      expect(grade.prompt).toContain('- criterion-1: It works')
      expect(grade.prompt).not.toContain('### #kid')
      expect(passesOf(repo)[0]).toMatchObject({
        green: true,
        grade: [
          { card: 'criterion-1', score: 5, gap: '' },
          { card: 'scope-line', score: 5, gap: '' },
        ],
      })
      // The review still runs.
      expect(fake.calls().filter((c) => c.role === 'reviewer')).toHaveLength(1)
    })

    test('a diff over the size limit is cut, with a pointer to the full diff', async () => {
      const { repo, id } = setup()
      const big = 'x'.repeat(99) + '\n'
      const fake = judged([{ files: { 'done.txt': '', 'big.txt': big.repeat(700) } }])
      const r = await buildTicket(repo, fake, id)
      const base = r.base!
      const judges = fake.calls().filter((c) => c.prompt.startsWith('You are the grader') || c.role === 'reviewer')
      expect(judges).toHaveLength(2)
      for (const j of judges) {
        const diff = j.prompt.slice(j.prompt.indexOf('```diff\n') + 8, j.prompt.lastIndexOf('\n```'))
        const cut = diff.match(/\n\[\.\.\. (\d+) characters cut: run `git diff (\w+) HEAD` for the rest \.\.\.\]$/)!
        expect(cut).not.toBeNull()
        expect(cut[2]).toBe(base)
        expect(diff.length - cut[0].length).toBe(MAX_DIFF_CHARS)
        expect(Number(cut[1])).toBeGreaterThan(0)
      }
    })

    test('a silent grader is cancelled and counts as a failed step', async () => {
      const { repo, id } = setup()
      const fake = fakeClaude([{ match: 'You are the grader', times: 1, hangMs: 5000 }, ...JUDGES, { files: { 'done.txt': '' } }])
      const r = await buildTicket(repo, fake, id, { silenceMs: 400, checkTimeoutMs: 300_000 })
      expect(r).toMatchObject({ result: 'green', passes: 2 })
      const pass2 = fake.calls().filter((c) => c.prompt.includes('You are pass 2'))[0]
      expect(pass2.prompt).toContain('the grader step could not judge the change: cancelled for silence')
    })
  })

  describe('the review (#pipe-review)', () => {
    test('one review session reads the candidate after its checks and its grader pass, and no reviewer reads a red pass (#build-review-final)', async () => {
      const { repo, id } = setup()
      const fake = judged([{ match: 'You are pass 1 of', result: 'not yet' }, { files: { 'done.txt': '' } }])
      await buildTicket(repo, fake, id)
      const reviews = fake.calls().filter((c) => c.role === 'reviewer')
      expect(reviews).toHaveLength(1)
      expect(reviews[0].prompt).toContain('You are the code reviewer of a change that already passed its checks and its grader.')
      for (const area of ['design', 'maintainability', 'tests', 'security', 'performance'])
        expect(reviews[0].prompt).toContain(`- ${area}:`)
      const order = fake
        .calls()
        .map((c) => (c.prompt.startsWith('You are the grader') ? 'grade' : c.role === 'reviewer' ? 'review' : 'build'))
      // The grader runs beside the checks of every pass; the review only after a green one.
      expect(order).toEqual(['build', 'grade', 'build', 'grade', 'review'])
    })

    test('a HIGH finding sends the change back with the finding in the next brief, and the review runs again on the fix', async () => {
      const { repo, id } = setup()
      const fake = fakeClaude([
        JUDGES[0],
        {
          role: 'reviewer',
          times: 1,
          result: JSON.stringify([
            { area: 'tests', severity: 'HIGH', file: 'done.txt', line: 1, impact: 'a HIGH problem', fix: 'change it' },
          ]),
        },
        JUDGES[1],
        { files: { 'done.txt': '' } },
      ])
      const r = await buildTicket(repo, fake, id)
      expect(r).toMatchObject({ result: 'green', passes: 2 })
      expect(passesOf(repo)[0]).toMatchObject({ green: false, failure: 'review', review: [{ area: 'tests', severity: 'HIGH' }] })
      const pass2 = fake.calls().filter((c) => c.prompt.includes('You are pass 2'))[0]
      expect(pass2.prompt).toContain('HIGH (tests) done.txt:1 — a HIGH problem Fix: change it')
      expect(fake.calls().filter((c) => c.role === 'reviewer')).toHaveLength(2)
    })

    test('past its second review a build merges a green pass with no third review', async () => {
      const { repo, id } = setup()
      const high = JSON.stringify([{ area: 'design', severity: 'HIGH', impact: 'still wrong' }])
      const fake = fakeClaude([JUDGES[0], { role: 'reviewer', result: high }, { files: { 'done.txt': '' } }])
      const r = await buildTicket(repo, fake, id)
      expect(r).toMatchObject({ result: 'green', passes: 3 })
      expect(fake.calls().filter((c) => c.role === 'reviewer')).toHaveLength(2)
    })

    test('a broken review is a judge defect: it costs no pass, and its error is recorded', async () => {
      const { repo, id } = setup()
      const fake = fakeClaude([JUDGES[0], { role: 'reviewer', times: 1, result: 'no JSON here' }, JUDGES[1], { files: { 'done.txt': '' } }])
      const r = await buildTicket(repo, fake, id, { cap: 1 })
      expect(r).toMatchObject({ result: 'green', passes: 2 })
      expect(passesOf(repo)[0]).toMatchObject({ green: false, failure: 'step', failureRecord: { class: 'judge-defect', charged: false } })
    })

    test('MEDIUM and LOW findings are recorded and do not block', async () => {
      const { repo, id } = setup()
      const fake = fakeClaude([
        JUDGES[0],
        {
          role: 'reviewer',
          result: JSON.stringify([
            { area: 'design', severity: 'MEDIUM', impact: 'x' },
            { area: 'performance', severity: 'low', impact: 'y' },
          ]),
        },
        { files: { 'done.txt': '' } },
      ])
      const r = await buildTicket(repo, fake, id)
      expect(r).toMatchObject({ result: 'green', passes: 1 })
      const [record] = passesOf(repo)
      expect(record.review.map((f: { severity: string }) => f.severity).sort()).toEqual(['LOW', 'MEDIUM'])
    })
  })

  describe('a lost connection to the model provider (#build-offline)', () => {
    /** Resolves when the fake agent has been launched for the pass: the connection breaks after that. */
    const launched = async (fake: ReturnType<typeof judged>, pass: number) => {
      while (!fake.calls().some((c) => c.prompt.includes(`You are pass ${pass} of`))) await Bun.sleep(20)
    }
    /** The status the server would write: its probe at this moment. */
    const writeStatus = (repo: string, up: boolean, reason?: string) => {
      const now = new Date().toISOString()
      writeFileSync(
        join(repo, '.werk', 'connection.json'),
        JSON.stringify({ up, since: now, checkedAt: now, ...(reason ? { reason } : {}) }),
      )
    }

    test('a builder session cut off while the connection is down ends a free pass, and the next pass waits for the connection', async () => {
      const { repo, id } = setup()
      const fake = judged([
        {
          match: 'You are pass 1 of',
          files: { 'half.txt': 'half\n' },
          startMs: 1500,
          exitCode: 1,
          stderr: 'API Error: Unable to connect to API (ECONNRESET)',
        },
        { match: 'You are pass 2 of', files: { 'done.txt': '' } },
      ])
      writeStatus(repo, true)
      // One free pass would end the build at once under this ceiling, so an offline pass is outside it.
      const done = buildTicket(repo, fake, id, { checkTimeoutMs: 300_000, env: { WERK_MAX_UNCHARGED: '1' } })
      // The connection breaks while pass 1 runs, and stays down while pass 2 waits to start.
      await launched(fake, 1)
      writeStatus(repo, false, 'getaddrinfo ENOTFOUND api.anthropic.com')
      await Bun.sleep(4500)
      expect(fake.calls().filter((c) => c.prompt.includes('You are pass 2'))).toHaveLength(0)
      writeStatus(repo, true)
      const r = await done
      expect(r).toMatchObject({ result: 'green', passes: 2 })
      const records = passesOf(repo)
      expect(records[0]).toMatchObject({ green: false, failure: 'offline', checks: [] })
      expect(records[0].failureRecord).toMatchObject({ class: 'offline', charged: false })
      expect(records[0].silent).toBeFalsy()
      // The cut-off pass's edits are committed: the next pass starts from them.
      expect(git(repo, 'show', 'werk-build/B1~1:half.txt')).toBe('half')
      expect(boardOf(repo).tickets.get(id)).toMatchObject({ freePasses: 1 })
    })

    test('a connection error while the status says up is an ordinary infrastructure failure', async () => {
      const { repo, id } = setup()
      const fake = judged([
        { match: 'You are pass 1 of', exitCode: 1, stderr: 'API Error: Unable to connect to API (ECONNRESET)' },
        { match: 'You are pass 2 of', files: { 'done.txt': '' } },
      ])
      writeStatus(repo, true)
      // No server writes a newer probe, so the wait for one is short here.
      const r = await buildTicket(repo, fake, id, { checkTimeoutMs: 300_000, env: { WERK_CONNECTION_CONFIRM_MS: '300' } })
      expect(r).toMatchObject({ result: 'green', passes: 2 })
      expect(passesOf(repo)[0].failureRecord?.class).not.toBe('offline')
    })

    test('a silent builder while the connection is down is offline, not silent', async () => {
      const { repo, id } = setup()
      const fake = judged([
        { match: 'You are pass 1 of', hangMs: 5000 },
        { match: 'You are pass 2 of', files: { 'done.txt': '' } },
      ])
      writeStatus(repo, true)
      const done = buildTicket(repo, fake, id, { silenceMs: 400, checkTimeoutMs: 300_000 })
      await launched(fake, 1)
      writeStatus(repo, false, 'ETIMEDOUT')
      await Bun.sleep(1500)
      writeStatus(repo, true)
      const r = await done
      expect(r).toMatchObject({ result: 'green', passes: 2 })
      expect(passesOf(repo)[0]).toMatchObject({ failure: 'offline', failureRecord: { class: 'offline' } })
    })
  })

  describe('the overseer on silence (#build-overseer-silence)', () => {
    test('a silent builder is cancelled, and a fresh pass starts with the reason in its brief', async () => {
      const { repo, id } = setup()
      const fake = judged([
        { match: 'You are pass 1 of', files: { 'half.txt': 'half\n' }, hangMs: 5000 },
        { match: 'You are pass 2 of', files: { 'done.txt': '' } },
      ])
      const start = Date.now()
      const r = await buildTicket(repo, fake, id, { silenceMs: 400, checkTimeoutMs: 300_000 })
      expect(Date.now() - start).toBeLessThan(4500)
      expect(r).toMatchObject({ result: 'green', passes: 2 })
      const records = passesOf(repo)
      expect(records[0]).toMatchObject({ silent: true, green: false, failure: 'silence', checks: [] })
      // The silent pass's edits are committed: the repository stays the memory.
      expect(git(repo, 'show', 'werk-build/B1~1:half.txt')).toBe('half')
      const pass2 = fake.calls().filter((c) => c.prompt.includes('You are pass 2'))[0]
      expect(pass2.prompt).toContain('cancelled by the overseer: cancelled: no event for 400ms')
      // #build-overseer: the cancel is a werk_overseer line in the session log and the live log.
      const cancel = { type: 'werk_overseer', kind: 'silence', silenceMs: 400, act: 'cancel the session' }
      expect(readJsonl(join(repo, '.werk', 'runs', 'B1', 'pass-1.jsonl')).filter((e) => e.type === 'werk_overseer')).toEqual([
        expect.objectContaining(cancel),
      ])
      expect(readJsonl(join(repo, '.werk', 'runs', 'B1', 'live.jsonl')).filter((e) => e.type === 'werk_overseer')).toEqual([
        expect.objectContaining({ ...cancel, werk_session: 'pass-1' }),
      ])
    })

    test('a stall costs no pass, and a stall on every pass still ends the build, as silence (#build-router)', async () => {
      const { repo, id } = setup()
      const fake = judged([{ hangMs: 5000 }])
      const r = await buildTicket(repo, fake, id, { cap: 2, silenceMs: 300, checkTimeoutMs: 300_000 })
      expect(r).toMatchObject({ result: 'silence', passes: 6 })
      // Where the ticket goes next is the run's call (#build-stuck-park), not the build's.
      expect(boardOf(repo).tickets.get(id)).toMatchObject({
        lastEnd: 'silence',
        passes: 6,
        freePasses: 6,
      })
    })
  })

  describe('the wall-clock cap (#build-overseer-loop)', () => {
    test('a builder session that ends at the cap commits what it left, skips the checks, and fails a charged pass', async () => {
      const { repo, id } = setup()
      const fake = judged([
        { match: 'You are pass 1 of', files: { 'half.txt': 'half\n' }, hangMs: 5000 },
        { match: 'You are pass 2 of', files: { 'done.txt': '' } },
      ])
      const PATH = process.env.PATH
      process.env.PATH = `${fake.bin}:${PATH}`
      process.env.FAKE_CLAUDE_SCRIPT = fake.script
      try {
        const g = fold(readJsonl(join(repo, '.werk', 'log.jsonl')))
        const r = await build(repo, g, id, {
          cap: 5,
          // Long enough for the fake to write its file first, short of its 5 s hang.
          passTimeoutMs: 2000,
          silenceMs: 60_000,
          loopRun: 'B1',
          logPath: join(repo, '.werk', 'log.jsonl'),
          boardPath: join(repo, '.werk', 'board.jsonl'),
          pipelinePath: join(repo, '.werk', 'pipeline.jsonl'),
        })
        expect(r).toMatchObject({ result: 'green', passes: 2 })
      } finally {
        process.env.PATH = PATH
        delete process.env.FAKE_CLAUDE_SCRIPT
      }
      const first = passesOf(repo)[0]
      expect(first).toMatchObject({ green: false, failure: 'timeout', failureRecord: { class: 'looping', charged: true } })
      expect(first.checks).toEqual([])
      expect(git(repo, 'show', 'werk-build/B1~1:half.txt')).toBe('half')
      const pass2 = fake.calls().find((c) => c.prompt.includes('You are pass 2'))!
      expect(pass2.prompt).toContain('The last pass ran out of time')
      // The pass counts against the cap: it is not free.
      expect(boardOf(repo).tickets.get(id)).toMatchObject({ passes: 2, freePasses: 0 })
    })
  })

  describe('the overseer (#build-overseer-loop, #build-overseer-asks)', () => {
    const toolUse = (n: number) => ({
      type: 'assistant',
      message: { content: [{ type: 'tool_use', id: `t${n}`, name: 'Bash', input: { command: 'make test' } }] },
    })

    test('a pass the progress classifier calls looping is cancelled, and the next pass gets the reason', async () => {
      const { repo, id } = setup()
      const fake = judged([
        {
          match: 'You are the progress classifier',
          times: 1,
          result: '{"looping": true, "reason": "It runs make test again and again with no change."}',
        },
        { match: 'You are pass 1 of', files: { 'half.txt': 'half\n' }, events: [1, 2, 3, 4, 5, 6, 7, 8].map(toolUse), delayMs: 200 },
        { match: 'You are pass 2 of', files: { 'done.txt': '' } },
      ])
      const r = await buildTicket(repo, fake, id, { overseer: { progressMs: 300 } })
      expect(r).toMatchObject({ result: 'green', passes: 2 })
      const records = passesOf(repo)
      expect(records[0]).toMatchObject({ green: false, failure: 'looping' })
      const classifier = fake.calls().find((c) => c.prompt.includes('You are the progress classifier'))!
      expect(classifier.prompt).toContain('Bash {"command":"make test"}')
      expect(classifier.prompt).toContain('List, end to end.')
      expect(classifier.argv.slice(-2)).toEqual(['--tools', ''])
      const pass2 = fake.calls().find((c) => c.prompt.includes('You are pass 2'))!
      expect(pass2.prompt).toContain('it was looping: It runs make test again and again with no change.')
      expect(git(repo, 'show', 'werk-build/B1~1:half.txt')).toBe('half')
      const live = readJsonl(join(repo, '.werk', 'runs', 'B1', 'live.jsonl'))
      expect(live.find((e) => e.type === 'werk_overseer' && e.kind === 'progress')).toMatchObject({ looping: true, werk_session: 'pass-1' })
      // #build-overseer: the verdict and its cancel are in the session log too.
      const own = readJsonl(join(repo, '.werk', 'runs', 'B1', 'pass-1.jsonl')).filter((e) => e.type === 'werk_overseer')
      expect(own).toEqual([
        expect.objectContaining({
          kind: 'progress',
          looping: true,
          act: 'cancel the session',
          reason: 'It runs make test again and again with no change.',
        }),
      ])
    })

    test('the progress classifier watches the grader too, and a looping grader fails the pass as looping', async () => {
      const { repo, id } = setup()
      const fake = fakeClaude([
        {
          match: 'You are the progress classifier',
          times: 1,
          result: '{"looping": true, "reason": "It reads the same file again and again."}',
        },
        { match: 'You are the grader', times: 1, events: [1, 2, 3, 4, 5, 6, 7, 8].map(toolUse), delayMs: 200 },
        ...JUDGES,
        { files: { 'done.txt': '' } },
      ])
      const r = await buildTicket(repo, fake, id, { overseer: { progressMs: 300 } })
      expect(r).toMatchObject({ result: 'green', passes: 2 })
      const records = passesOf(repo)
      expect(records[0]).toMatchObject({ green: false, failure: 'looping' })
      const classifier = fake.calls().find((c) => c.prompt.includes('You are the progress classifier'))!
      expect(classifier.prompt).toContain('An agent of the "grade-1" step')
      // The review reads only the candidate that passed its grader: the green second pass.
      expect(fake.calls().filter((c) => c.role === 'reviewer')).toHaveLength(1)
      const pass2 = fake.calls().find((c) => c.prompt.includes('You are pass 2'))!
      expect(pass2.prompt).toContain('it was looping: It reads the same file again and again.')
      const own = readJsonl(join(repo, '.werk', 'runs', 'B1', 'grade-1.jsonl')).filter((e) => e.type === 'werk_overseer')
      expect(own).toEqual([expect.objectContaining({ kind: 'progress', looping: true })])
    })

    test('a classifier answers each permission ask, and a deny carries its comment back to the builder', async () => {
      const { repo, id } = setup()
      const fake = judged([
        { match: 'rm -rf', result: '{"allow": false, "comment": "It deletes files outside the project."}' },
        { match: 'You are the permission classifier', result: 'I am not sure.' },
        {
          asks: [
            { tool: 'Bash', input: { command: 'rm -rf ~/work' } },
            { tool: 'WebFetch', input: { url: 'https://example.com' } },
          ],
          files: { 'done.txt': '' },
        },
      ])
      const r = await buildTicket(repo, fake, id)
      expect(r).toMatchObject({ result: 'green', passes: 1 })
      const answers = readJsonl(`${fake.script}.asks.jsonl`).map((x) => x.response)
      expect(answers[0]).toEqual({ behavior: 'deny', message: 'It deletes files outside the project.', interrupt: false })
      // No verdict is a deny: nobody judged the call safe.
      expect(answers[1].behavior).toBe('deny')
      expect(answers[1].message).toContain('could not judge')
      const classifier = fake.calls().find((c) => c.prompt.includes('rm -rf'))!
      expect(classifier.prompt).toContain('You are the permission classifier')
      expect(classifier.prompt).toContain('List')
      // Every answer is in the event log.
      const live = readJsonl(join(repo, '.werk', 'runs', 'B1', 'live.jsonl')).filter((e) => e.type === 'werk_overseer')
      expect(live.map((e) => [e.kind, e.tool, e.allow])).toEqual([
        ['ask', 'Bash', false],
        ['ask', 'WebFetch', false],
      ])
      // #ms-cost: each classifier call is a session step of the pass, in a stage of its own,
      // with its transcript. It is not a pass.
      const pipeline = readJsonl<PipelineEvent>(join(repo, '.werk', 'pipeline.jsonl'))
      const calls = pipeline
        .filter(
          (e) => e.type === 'step.ended' && e.payload.step === 'session' && (e.payload as BuildStepEnded).name?.startsWith('overseer-'),
        )
        .map((e) => e.payload as BuildStepEnded)
      expect(calls.map((p) => [p.name, p.pass, p.file, stageOf(p.name!)])).toEqual([
        ['overseer-1', 1, '.werk/runs/B1/ask-1.jsonl', 'overseer'],
        ['overseer-2', 1, '.werk/runs/B1/ask-2.jsonl', 'overseer'],
      ])
      expect(foldPasses(pipeline).map((p) => p.pass)).toEqual([1])
    })
  })
})

describe('the builder loop: a decision no card makes (#build-missing-decision)', () => {
  test('a pass that names a spec gap and stays red makes the next pass a decision pass', async () => {
    const { repo, id } = setup()
    const fake = judged([
      { match: 'You are pass 1 of', result: 'started' },
      {
        match: 'You are pass 2 of',
        result: 'tried',
        sh: [`werk ticket cause ${id} spec-gap --question "Where does the list live?" --reason "no card says it"`],
      },
      { match: 'You are pass 3 of', files: { 'done.txt': 'ok\n' } },
    ])
    const r = await buildTicket(repo, fake, id, { cap: 3 })
    expect(r).toMatchObject({ result: 'green', passes: 3 })
    const prompts = fake
      .calls()
      .map((c) => c.prompt)
      .filter((p) => p.includes('You are pass'))
    expect(prompts[1]).not.toContain('This is a decision pass')
    expect(prompts[2]).toContain('## This is a decision pass')
    expect(prompts[2]).toContain('because a pass named a spec gap as the cause of a failure: Where does the list live? — no card says it')
    expect(prompts[2]).toContain(`werk decide ${id} --question "<the question>"`)
    expect(passesOf(repo).map((p) => p.decision)).toEqual([
      undefined,
      undefined,
      'a pass named a spec gap as the cause of a failure: Where does the list live? — no card says it',
    ])
  })

  test('the grader of a follow-up ticket reads each held-out scenario in full as a story of the ticket (#pipe-grader)', async () => {
    const repo = makeRepo({ Makefile: MAKEFILE })
    writeLog(repo, [{ id: 'kid', body: 'Kid body.' }])
    const scenario = 'Scenario: G2 opens again\nGiven a merged ticket\nWhen the person approves G2\nThen G2 opens for the next tip'
    const text = followUpText({ steps: [{ id: '01.1', ticket: 'r1/01', text: scenario }], cites: ['kid'], checks: ['make test'] })
    const id = planTicket(repo, { num: '02', text, followUpOf: 'r1/01' })
    const fake = judged([{ match: 'You are pass 1 of', files: { 'done.txt': '' } }])
    await buildTicket(repo, fake, id)
    const grade = fake.calls().find((c) => c.prompt.includes('You are the grader'))!.prompt
    expect(grade.slice(grade.indexOf('## User stories'), grade.indexOf('## Decided cards'))).toContain(scenario)
  })

  describe('a pass that ends on a spec gap does not count against the cap (#build-retry-cap)', () => {
    const asks = (card: string) => ({
      match: 'You are the grader',
      times: 1,
      result: JSON.stringify([{ card, score: 2, gap: 'the ticket asks for what #kid forbids', person: true }]),
    })

    test('a grader gap only a person can settle on the last counted pass still gets its decision pass', async () => {
      const { repo, id } = setup()
      const fake = judged([{ files: { 'done.txt': 'ok\n' } }], [asks('criterion-1'), ...JUDGES])
      const r = await buildTicket(repo, fake, id, { cap: 1 })
      expect(r).toMatchObject({ result: 'green', passes: 2 })
      const prompts = fake
        .calls()
        .map((c) => c.prompt)
        .filter((p) => p.includes('You are pass'))
      expect(prompts[1]).toContain('because the grader said a person must settle: the ticket asks for what #kid forbids')
      expect(passesOf(repo).map((p) => p.failureRecord?.class)).toEqual(['person-gap', undefined])
      const t = boardOf(repo).tickets.get(id)!
      expect(t).toMatchObject({ passes: 2, freePasses: 1 })
    })

    test('the arbiter answers a gap the grader says needs a decision; the answer is on the board, and the next pass and grader hold to it (#build-arbiter)', async () => {
      const { repo, id } = setup()
      const ruling = {
        rule: 'The list keeps the order items were added in.',
        options: [
          { label: 'Insertion order', why: 'what the code does now' },
          { label: 'Sorted by name', why: 'a second rule to keep' },
        ],
        chosen: 'Insertion order',
        reason: 'It is the smallest change.',
        cards: ['kid'],
        blocking: false,
      }
      const fake = judged(
        [{ files: { 'done.txt': 'ok\n' } }],
        [asks('criterion-1'), { role: 'arbiter', result: JSON.stringify(ruling) }, ...JUDGES],
      )
      const r = await buildTicket(repo, fake, id, { cap: 1 })
      expect(r).toMatchObject({ result: 'green', passes: 2 })
      const arbiter = fake.calls().find((c) => c.role === 'arbiter')!
      expect(arbiter.prompt).toContain('the ticket asks for what #kid forbids')
      expect(boardOf(repo).tickets.get(id)!.decisions).toEqual([
        expect.objectContaining({
          decision: 'd1',
          rule: ruling.rule,
          chosen: 'Insertion order',
          by: 'arbiter',
          source: 'grader',
          cards: ['kid'],
          pass: 1,
        }),
      ])
      const pass2 = fake.calls().find((c) => c.prompt.includes('You are pass 2 of'))!.prompt
      expect(pass2).toContain('## Decisions made during this run')
      expect(pass2).toContain(`${id} d1: The list keeps the order items were added in.`)
      const grader2 = fake
        .calls()
        .filter((c) => c.prompt.includes('You are the grader'))
        .at(-1)!.prompt
      expect(grader2).toContain(`${id} d1: The list keeps the order items were added in.`)
    })

    test('a builder that calls a finding wrong, met by the same finding again, gets an arbiter ruling; a waived line fails the ticket no more (#build-dispute)', async () => {
      const { repo, id } = setup()
      const kidLow = JSON.stringify(
        ['criterion-1', 'scope-line', 'kid', 'base'].map((card) => ({
          card,
          score: card === 'kid' ? 2 : 4,
          gap: card === 'kid' ? 'the list is not sorted' : '',
        })),
      )
      const ruling = {
        rule: 'The kid card does not ask for a sorted list.',
        options: [],
        chosen: 'Waive the finding: the code is right for this ticket',
        reason: 'Kid body says nothing about order.',
        cards: ['kid'],
      }
      const fake = judged(
        [
          { match: 'You are pass 1 of', files: { 'done.txt': 'ok\n' } },
          {
            match: 'You are pass 2 of',
            result: 'unchanged',
            sh: [`werk ticket cause ${id} false-finding --lines kid --reason "kid says nothing about order"`],
          },
        ],
        [{ match: 'You are the grader', result: kidLow }, { role: 'arbiter', result: JSON.stringify(ruling) }, JUDGES[1]],
      )
      const r = await buildTicket(repo, fake, id)
      expect(r).toMatchObject({ result: 'green', passes: 2 })
      expect(passesOf(repo)[1]).toMatchObject({ green: true, waived: ['kid'] })
      expect(boardOf(repo).tickets.get(id)!.decisions[0]).toMatchObject({ source: 'dispute', by: 'arbiter', waives: ['kid'] })
      expect(fake.calls().find((c) => c.role === 'arbiter')!.prompt).toContain(
        'The builder answered that the finding is wrong: kid says nothing about order',
      )
    })

    test('the first grade of a later build starts from the last grade of the ticket (#build-findings-ledger)', async () => {
      const { repo, id } = setup()
      const lines = (kid: number) =>
        JSON.stringify(
          ['criterion-1', 'scope-line', 'kid', 'base'].map((card) => ({
            card,
            score: card === 'kid' ? kid : 4,
            gap: card === 'kid' && kid < 3 ? 'the list is lost' : '',
          })),
        )
      const first = judged([{ result: 'nothing' }], [{ match: 'You are the grader', result: lines(2) }, JUDGES[1]])
      await buildTicket(repo, first, id, { cap: 1 })
      const second = judged([{ files: { 'done.txt': '' } }], [{ match: 'You are the grader', result: lines(4) }, JUDGES[1]])
      await buildTicket(repo, second, id, { loopRun: 'B2' })
      const grade = second.calls().find((c) => c.prompt.includes('You are the grader'))!.prompt
      expect(grade).toContain('## The earlier grade of this ticket')
      expect(grade).toContain('- kid (score 2): the list is lost')
    })

    test('an arbiter answer that is unreadable twice records no decision, and the next pass decides the gap (#build-arbiter-unreadable)', async () => {
      const { repo, id } = setup()
      const fake = judged(
        [{ files: { 'done.txt': 'ok\n' } }],
        [asks('criterion-1'), { role: 'arbiter', result: 'I am not sure.' }, ...JUDGES],
      )
      const r = await buildTicket(repo, fake, id, { cap: 1 })
      expect(r).toMatchObject({ result: 'green', passes: 2 })
      expect(fake.calls().filter((c) => c.role === 'arbiter')).toHaveLength(2)
      expect(boardOf(repo).tickets.get(id)!.decisions).toEqual([])
      expect(passesOf(repo).map((p) => p.failureRecord?.class)).toEqual(['person-gap', undefined])
      const pass2 = fake.calls().find((c) => c.prompt.includes('You are pass 2 of'))!.prompt
      expect(pass2).toContain('because the grader said a person must settle: the ticket asks for what #kid forbids')
    })

    test('a question the arbiter can rank no option for ends the build on that question (#build-arbiter)', async () => {
      const { repo, id } = setup()
      const ruling = {
        rule: 'Needs the payment provider account',
        options: [{ label: 'Wait for the account', why: '' }],
        chosen: 'Wait for the account',
        reason: 'No account exists.',
        cards: ['kid'],
        blocking: true,
      }
      const fake = judged(
        [{ files: { 'done.txt': 'ok\n' } }],
        [asks('criterion-1'), { role: 'arbiter', result: JSON.stringify(ruling) }, ...JUDGES],
      )
      const r = await buildTicket(repo, fake, id)
      expect(r).toMatchObject({ result: 'question', passes: 1 })
      expect(boardOf(repo).tickets.get(id)!.decisions[0]).toMatchObject({ blocking: true })
    })

    test('a cause the builder names is a hint in the failure record, and gives no pass back (#build-failure-record)', async () => {
      const { repo, id } = setup()
      const fake = judged([
        { match: 'You are pass 1 of', result: 'started' },
        {
          match: 'You are pass 2 of',
          result: 'tried',
          sh: [`werk ticket cause ${id} spec-gap --question "Where does the list live?" --reason "no card says it"`],
        },
        { match: 'You are pass 3 of', files: { 'done.txt': 'ok\n' } },
      ])
      const r = await buildTicket(repo, fake, id, { cap: 2 })
      expect(r).toMatchObject({ result: 'cap', passes: 2 })
      expect(passesOf(repo)[1].failureRecord).toMatchObject({ class: 'code', charged: true, hint: { cause: 'spec-gap' } })
      expect(boardOf(repo).tickets.get(id)!.freePasses).toBe(0)
    })
  })

  test('a card an earlier build of the ticket proposed reaches the builder and the grader, and the green build records it on the board', async () => {
    const { repo, id } = setup()
    const log = join(repo, '.werk', 'log.jsonl')
    const seq = readJsonl(log).length
    appendBoard(repo, 'ticket.obligation', { id, obligation: 'build-OLD', cites: ['kid'] })
    const events = [
      {
        type: 'node.proposed',
        payload: {
          id: 'kid-where',
          kind: 'card',
          title: 'The list lives in one file',
          why: 'No card said where.',
          body: 'One file per project.',
          status: 'decided',
          obligation: 'build-OLD',
        },
      },
    ]
    appendFileSync(
      log,
      events.map((e, i) => JSON.stringify({ seq: seq + i + 1, at: '2026-10-01T10:00:00.000Z', actor: 'agent', ...e })).join('\n') + '\n',
    )
    const grader = {
      match: 'You are the grader',
      result: JSON.stringify(['criterion-1', 'scope-line', 'kid', 'base', 'kid-where'].map((card) => ({ card, score: 4, gap: '' }))),
    }
    const fake = judged([{ match: 'You are pass 1 of', files: { 'done.txt': 'ok\n' } }], [grader, JUDGES[1]])
    const r = await buildTicket(repo, fake, id)
    expect(r).toMatchObject({ result: 'green', passes: 1 })
    const pass1 = fake.calls().find((c) => c.prompt.includes('You are pass 1'))!.prompt
    expect(pass1).toContain('## Decisions earlier passes of this ticket proposed')
    expect(pass1).toContain('### #kid-where — The list lives in one file')
    expect(fake.calls().find((c) => c.prompt.includes('You are the grader'))!.prompt).toContain('kid-where')
    expect(Object.keys(boardOf(repo).tickets.get(id)!.proposals ?? {})).toEqual(['kid-where'])
  })
})

describe('the ceiling on free passes in one build (#build-died, #build-retry-cap)', () => {
  const ev = (type: string, payload: Record<string, unknown>, seq: number): BoardEvent =>
    ({ seq, at: '2026-10-01T10:00:00.000Z', actor: 'agent', type, payload: { id: 'r/01', ...payload } }) as BoardEvent
  const free = (seq: number, cls = 'env') => ev('ticket.pass', { green: false, free: true, class: cls }, seq)

  test('a build that goes on after a death keeps the free passes it spent, the death included', () => {
    const events = [
      free(1),
      free(2),
      ev('ticket.pass', { green: false, class: 'code' }, 3),
      ev('ticket.build.ended', { result: 'died' }, 4),
    ]
    expect(freeSinceDeath(events, 'r/01')).toBe(3)
    // A second death adds to the same build's count.
    expect(freeSinceDeath([...events, free(5), ev('ticket.build.ended', { result: 'died' }, 6)], 'r/01')).toBe(5)
  })

  test('any other end starts the count again, and an offline pass is outside the ceiling', () => {
    expect(freeSinceDeath([free(1), free(2), ev('ticket.build.ended', { result: 'cap' }, 3)], 'r/01')).toBe(0)
    expect(freeSinceDeath([free(1, 'offline'), ev('ticket.build.ended', { result: 'died' }, 2)], 'r/01')).toBe(1)
    expect(freeSinceDeath([free(1), ev('ticket.build.ended', { result: 'died' }, 2)], 'r/02')).toBe(0)
  })
})

describe('a held-out step red only after the main line merged in (#build-heldout-main-clash)', () => {
  /** A ticket whose step 01.1 is green on pass 1 and red on pass 2, and whose final review sends
   *  pass 1 back. `moveMain` lands another ticket's commit on the main line during pass 1, so the
   *  tip-in of pass 2 merges it in. */
  async function run(moveMain: boolean) {
    const { repo, id } = setup()
    const fake = judged([{ match: 'You are pass 1 of', files: { 'done.txt': 'ok\n' } }, { result: 'done' }])
    const results: Record<number, 'pass' | 'fail'> = { 1: 'pass', 2: 'fail', 3: 'pass' }
    const stepsGate: Gate = async (ctx) => {
      const result = results[ctx.pass]
      const record = { ownSteps: [{ id: '01.1', result }] }
      return result === 'fail'
        ? { record, failure: { kind: 'check', cmd: 'held-out step 01.1', code: 1, tail: 'What the test saw: no list' } }
        : { record }
    }
    const review: Gate = async (ctx) => {
      if (ctx.pass !== 1) return { record: {} }
      if (moveMain) {
        writeFileSync(join(repo, 'other.txt'), 'another ticket\n')
        git(repo, 'add', 'other.txt')
        git(repo, 'commit', '-q', '-m', 'another ticket merged')
      }
      return { record: {}, failure: { kind: 'check', cmd: 'review', code: 1, tail: 'a finding' } }
    }
    const r = await buildTicket(repo, fake, id, { cap: 2, stepsGate, finalGates: [review] })
    return { r, passes: passesOf(repo) }
  }

  test('steps green on the last candidate and red after the tip merged in cost no pass, and the builder still gets them', async () => {
    const { r, passes } = await run(true)
    // Cap 2: pass 1 is charged, pass 2 is free, so pass 3 still runs and goes green.
    expect(r).toMatchObject({ result: 'green', passes: 3 })
    expect(passes.map((p) => [p.failureRecord?.class, p.failureRecord?.charged])).toEqual([
      ['code', true],
      ['conflict', false],
      [undefined, undefined],
    ])
    expect(passes[1].failureRecord!.why).toContain('held-out step 01.1')
    expect(passes[1].green).toBe(false)
  })

  test('a conflict pass after a green build compares with the last candidate of that build', async () => {
    const { repo, id } = setup()
    const gate =
      (results: Array<'pass' | 'fail'>): Gate =>
      async (ctx) => {
        const result = results[ctx.pass - 1]
        const record = { ownSteps: [{ id: '01.1', result }] }
        return result === 'fail'
          ? { record, failure: { kind: 'check', cmd: 'held-out step 01.1', code: 1, tail: 'What the test saw: no list' } }
          : { record }
      }
    const pass: Gate = async () => ({ record: {} })
    const fake1 = judged([{ files: { 'done.txt': 'ok\n' } }])
    expect(await buildTicket(repo, fake1, id, { stepsGate: gate(['pass']), finalGates: [pass] })).toMatchObject({ result: 'green' })
    writeFileSync(join(repo, 'other.txt'), 'another ticket\n')
    git(repo, 'add', 'other.txt')
    git(repo, 'commit', '-q', '-m', 'another ticket merged first')
    // The merge queue sends the conflicted ticket back to building.
    appendBoard(repo, 'ticket.moved', { id, to: 'building' })
    const fake2 = judged([{ result: 'done' }])
    const r = await buildTicket(repo, fake2, id, {
      cap: 1,
      loopRun: 'B2',
      resolveFrom: 'werk-build/B1',
      stepsGate: gate(['fail', 'pass']),
      finalGates: [pass],
    })
    expect(r).toMatchObject({ result: 'green', passes: 2 })
    expect(passesOf(repo).filter((p) => p.loopRun === 'B2')[0].failureRecord).toMatchObject({ class: 'conflict', charged: false })
  })

  test('the same red step with no main-line change since the last candidate is charged', async () => {
    const { r, passes } = await run(false)
    expect(r).toMatchObject({ result: 'cap', passes: 2 })
    expect(passes.map((p) => [p.failureRecord?.class, p.failureRecord?.charged])).toEqual([
      ['code', true],
      ['code', true],
    ])
  })
})

describe('the extra try of not-run held-out steps before the merge (#val-heldout-notrun-before-merge)', () => {
  /** A steps gate whose step 01.2 is not run on every candidate. Its extra try on pass `n` ends
   *  with `retry[n - 1]`, and records the pass in `tries`. */
  const gateWith =
    (retry: Array<'pass' | 'fail' | 'binder-error'>, tries: number[]): Gate =>
    async (ctx) => ({
      record: {
        ownSteps: [
          { id: '01.1', result: 'pass' },
          { id: '01.2', result: 'binder-error' },
        ],
      },
      beforeMerge: async () => {
        tries.push(ctx.pass)
        const result = retry[ctx.pass - 1]
        const record = {
          ownSteps: [
            { id: '01.1', result: 'pass' },
            { id: '01.2', result },
          ],
          ...(result === 'binder-error' ? { notRunSteps: ['01.2'] } : {}),
        }
        return result === 'fail'
          ? { record, failure: { kind: 'check', cmd: 'held-out step 01.2', code: 1, tail: 'What the test saw: no item' } }
          : { record }
      },
    })

  test('a step red on the extra try fails the pass, and the next pass builds with it', async () => {
    const { repo, id } = setup()
    const tries: number[] = []
    const fake = judged([{ match: 'You are pass 1 of', files: { 'done.txt': 'ok\n' } }, { result: 'done' }])
    const r = await buildTicket(repo, fake, id, {
      cap: 2,
      stepsGate: gateWith(['fail', 'pass'], tries),
      finalGates: [async () => ({ record: {} })],
    })
    expect(r).toMatchObject({ result: 'green', passes: 2 })
    expect(tries).toEqual([1, 2])
    const passes = passesOf(repo)
    expect(passes.map((p) => [p.green, p.failure])).toEqual([
      [false, 'check'],
      [true, undefined],
    ])
    expect(passes[0].ownSteps).toEqual([
      { id: '01.1', result: 'pass' },
      { id: '01.2', result: 'fail' },
    ])
    expect(fake.calls().find((c) => c.prompt.includes('You are pass 2 of'))!.prompt).toContain('held-out step 01.2')
  })

  test('a step still not run after the extra try does not hold the merge, and the pass record lists it', async () => {
    const { repo, id } = setup()
    const tries: number[] = []
    const fake = judged([{ match: 'You are pass 1 of', files: { 'done.txt': 'ok\n' } }])
    const r = await buildTicket(repo, fake, id, {
      stepsGate: gateWith(['binder-error'], tries),
      finalGates: [async () => ({ record: {} })],
    })
    expect(r).toMatchObject({ result: 'green', passes: 1 })
    expect(tries).toEqual([1])
    expect(passesOf(repo)[0]).toMatchObject({ green: true, notRunSteps: ['01.2'] })
  })

  test('a candidate that a final gate sends back gets no extra try: the next candidate tries the step', async () => {
    const { repo, id } = setup()
    const tries: number[] = []
    const fake = judged([{ match: 'You are pass 1 of', files: { 'done.txt': 'ok\n' } }, { result: 'done' }])
    const review: Gate = async (ctx) =>
      ctx.pass === 1 ? { record: {}, failure: { kind: 'check', cmd: 'review', code: 1, tail: 'a finding' } } : { record: {} }
    const r = await buildTicket(repo, fake, id, { cap: 2, stepsGate: gateWith(['pass', 'pass'], tries), finalGates: [review] })
    expect(r).toMatchObject({ result: 'green', passes: 2 })
    expect(tries).toEqual([2])
  })
})

describe('commits and the report of a pass (#build-commits-loop, #build-report-local)', () => {
  test('a pass that commits its own work gets no loop commit, and its report folder is on its record', async () => {
    const { repo, id } = setup()
    const fake = judged([
      {
        match: 'You are pass 1 of',
        files: { 'done.txt': 'ok\n' },
        sh: [
          'git add done.txt && git commit -q -m "feat: add the done file" -m "Werk-Ticket: x"',
          'printf "# Done\\n" > "$WERK_REPORT/report.md"',
        ],
      },
    ])
    const r = await buildTicket(repo, fake, id)
    expect(r).toMatchObject({ result: 'green', passes: 1 })
    expect(git(repo, 'log', '--format=%s', `main..${r.branch}`)).toBe('feat: add the done file')
    const [first] = passesOf(repo)
    expect(first.report).toMatch(/report-1$/)
    expect(readFileSync(join(repo, first.report, 'report.md'), 'utf8')).toBe('# Done\n')
  })

  test('files a pass left uncommitted become one chore commit with the ticket trailer, and a pass with no report has none', async () => {
    const { repo, id } = setup()
    const fake = judged([{ match: 'You are pass 1 of', files: { 'done.txt': 'ok\n' } }])
    const r = await buildTicket(repo, fake, id)
    expect(r).toMatchObject({ result: 'green', passes: 1 })
    expect(git(repo, 'log', '--format=%s', `main..${r.branch}`)).toBe(`chore: keep the files pass 1 of ${id} left uncommitted`)
    expect(git(repo, 'log', '-1', '--format=%(trailers:key=Werk-Ticket,valueonly)', r.branch!)).toBe(id)
    expect(git(repo, 'log', '-1', '--format=%b', r.branch!)).toContain('- done.txt')
    expect(passesOf(repo)[0].report).toBeUndefined()
  })
})
