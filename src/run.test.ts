import { describe, expect, test } from 'bun:test'
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { appendBoard, foldBoard } from './board.ts'
import { fold } from './fold.ts'
import type { BoardEvent, BoardEventMap } from './board.ts'
import { fakeClaude, git, MAKEFILE, makeRepo, planTicket, readJsonl, runCli, writeLog } from './testing/fixture.ts'
import type { FakeRule } from './testing/fake-claude.ts'
import { foldPasses } from './pipeline.ts'
import type { BuildStepEnded, PipelineEvent } from './pipeline.ts'
import { JUDGES, SPEC, ticket } from './testing/samples.ts'

export const FAST = ['--wait', '--timeout', '20', '--silence', '5', '--check-timeout', '20']

/** `make test` passes once done.txt exists. `make merged` fails in a merge-queue tree and in the
 *  tree of a full run until the file named by $FLAG exists, so a ticket can be green alone and
 *  red on the main line. */
const MAKE = `${MAKEFILE}merged:\n\t@case "$$PWD" in *werk-merge-wt*|*werk-main-wt*) test -f "$(FLAG)" || (echo "red on the main line" && exit 1) ;; esac\n`

export function setupRun(o: { second?: { blockedBy?: string[]; checks?: string }; checks?: string; kid?: string } = {}) {
  const repo = makeRepo({ Makefile: MAKE })
  writeLog(repo, [
    { id: 'root', body: 'The root decision.' },
    { id: 'kid', parent: 'root', body: o.kid ?? 'Kid body.' },
  ])
  const first = planTicket(repo, { num: '01', text: ticket({ title: 'First', cites: 'kid', stories: '1', checks: o.checks }), spec: SPEC })
  const second = o.second
    ? planTicket(repo, {
        num: '02',
        text: ticket({ title: 'Second', cites: 'kid', stories: '2', checks: o.second.checks }),
        blockedBy: o.second.blockedBy,
      })
    : undefined
  return { repo, first, second }
}

export const boardEvents = (repo: string) => readJsonl<BoardEvent>(join(repo, '.werk', 'board.jsonl'))
export const boardOf = (repo: string) => foldBoard(boardEvents(repo))
const judged = (rules: FakeRule[]) => fakeClaude([...JUDGES, ...rules])

/** The builder of the first ticket records this decision. */
const decision = (first: string) =>
  `werk decide ${first} --question "Where does the list live?" --option "One file — simplest" --option "A database — more moving parts" --chosen "One file" --title "The list lives in one file per project." --rule "The list lives in one file per project." --why "It is the smallest change." --review "Two people edit one list at the same time." --card kid`
/** The review proposes one decided card under #kid and records the first decision on it. */
const place = (first: string, id: string) => [
  `werk add ${id} --who you --title "The list lives in one file per project" --why "It is the smallest change." --parent kid`,
  `werk kill ${id} --form manual --text "Two people edit one list at the same time."`,
  `werk edit ${id} --no-basis "It rests on the card it refines." --unchallenged "No other answer came up."`,
  `werk status ${id} decided`,
  `werk card-decision ${first}:d1 --card ${id}`,
]
const placed = (id: string) =>
  JSON.stringify({
    groups: [{ title: 'Where data lives', cards: [{ id, sentence: 'The list lives in one file per project.' }] }],
    notes: [],
  })
const reviewerCalls = (fake: ReturnType<typeof fakeClaude>) => fake.calls().filter((c) => c.role === 'card-reviewer')

describe('werk run: the merge loop (#build-merge)', () => {
  test('builds one ticket at a time, merges each onto the main line, and unblocks the next', async () => {
    const { repo, first, second } = setupRun({ second: { blockedBy: ['r1/01'] } })
    const fake = judged([
      { match: 'Ticket: First', files: { 'done.txt': 'one\n' } },
      { match: 'Ticket: Second', files: { 'two.txt': 'two\n' } },
    ])
    const r = await runCli(repo, fake, ['run', 'r1', ...FAST])
    expect(r.code).toBe(0)
    const out = JSON.parse(r.stdout)
    expect(out).toMatchObject({ run: 'r1', end: 'gate' })
    expect(out.merges.map((m: { ticket: string; green: boolean }) => [m.ticket, m.green])).toEqual([
      [first, true],
      [second, true],
    ])

    // The main line holds both tickets' work, and its checkout followed it (#build-merge).
    expect(git(repo, 'show', 'main:done.txt')).toBe('one')
    expect(git(repo, 'show', 'main:two.txt')).toBe('two')
    expect(readFileSync(join(repo, 'two.txt'), 'utf8')).toBe('two\n')
    expect(git(repo, 'status', '--porcelain')).toBe('')
    expect(git(repo, 'branch', '--list', 'werk-run/*')).toBe('')
    expect(git(repo, 'worktree', 'list').split('\n')).toHaveLength(1)

    // Serial: the second ticket starts only after the first is done, and moves with a reason.
    const ev = boardEvents(repo)
    const doneFirst = ev.findIndex(
      (e) => e.type === 'ticket.moved' && (e.payload as { id: string }).id === first && (e.payload as { to: string }).to === 'done',
    )
    const unblocked = ev.findIndex(
      (e) => e.type === 'ticket.moved' && (e.payload as { id: string }).id === second && (e.payload as { to: string }).to === 'ready',
    )
    const startSecond = ev.findIndex((e) => e.type === 'ticket.build.started' && (e.payload as { id: string }).id === second)
    expect(doneFirst).toBeGreaterThan(-1)
    expect(unblocked).toBeGreaterThan(doneFirst)
    expect(startSecond).toBeGreaterThan(unblocked)
    expect((ev[unblocked].payload as { reason: string }).reason).toContain('r1/01')

    const b = boardOf(repo)
    expect(b.tickets.get(first)).toMatchObject({ column: 'done', lastMerge: { green: true } })
    expect(b.tickets.get(second!)).toMatchObject({ column: 'done' })
  })

  test('a red check on the main line does not stop the merge, and the full run files one follow-up that fixes it (#build-merge-red, #build-run-monitor)', async () => {
    const flagDir = mkdtempSync(join(tmpdir(), 'werk-flag-'))
    const flag = join(flagDir, 'flag')
    const { repo, first } = setupRun({ checks: '- `make test`\n- `make merged`' })
    const fake = judged([
      { match: 'Ticket: Fix the red checks', files: { 'fix.txt': 'fixed\n' }, sh: [`touch "${flag}"`] },
      { match: 'Ticket: First', files: { 'done.txt': 'one\n' } },
    ])
    const before = git(repo, 'rev-parse', 'HEAD')
    const r = await runCli(repo, fake, ['run', 'r1', ...FAST], { FLAG: flag })
    expect(r.code).toBe(0)
    const out = JSON.parse(r.stdout)
    // Both merges are green: the first with a red check, the follow-up with none.
    expect(out.merges.map((m: { green: boolean }) => m.green)).toEqual([true, true])
    expect(out.builds).toHaveLength(2)
    expect(git(repo, 'show', 'main:done.txt')).toBe('one')
    expect(git(repo, 'show', 'main:fix.txt')).toBe('fixed')
    expect(git(repo, 'rev-parse', 'HEAD')).not.toBe(before)
    expect(git(repo, 'rev-parse', 'HEAD')).toBe(out.merges[1].commit)

    // The first merge names the red check. The follow-up cites nothing blocking, quotes the output.
    const ev = boardEvents(repo)
    const merges = ev
      .filter((e) => e.type === 'ticket.merge')
      .map((e) => e.payload as { id: string; green: boolean; failedChecks?: string[] })
    expect(merges.map((m) => [m.id, m.green, m.failedChecks])).toEqual([
      [first, true, ['make merged']],
      ['r1/02', true, undefined],
    ])
    const planned = ev
      .filter((e) => e.type === 'ticket.planned' && (e.payload as { followUpOf?: string }).followUpOf === first)
      .map((e) => e.payload as { id: string; title: string; blockedBy: string[] })
    expect(planned).toHaveLength(1)
    expect(planned[0]).toMatchObject({ id: 'r1/02', title: `Fix the red checks of ${first}`, blockedBy: [] })
    const text = readFileSync(join(repo, '.werk', 'tickets', 'r1', '02.md'), 'utf8')
    expect(text).toContain('red on the main line')
    expect(text).toContain('- `make merged`')
    expect(boardOf(repo).tickets.get(first)).toMatchObject({ column: 'done' })

    // #ms-store: each merge attempt is a step under the build it merges, and each of its
    // checks a step with its whole output in a file beside the log (#ms-store-detail). A red
    // check runs once.
    const pipeline = readJsonl<PipelineEvent>(join(repo, '.werk', 'pipeline.jsonl'))
    const ends = pipeline.filter((e) => e.type === 'step.ended').map((e) => e.payload as BuildStepEnded)
    const mergeSteps = ends.filter((p) => p.step === 'merge')
    expect(mergeSteps.map((p) => [p.build, p.ticket, p.result])).toEqual([
      [out.builds[0].loopRun, first, 'green'],
      [out.builds[1].loopRun, 'r1/02', 'green'],
    ])
    const mergeChecks = ends.filter((p) => p.step === 'check' && p.pass === undefined)
    expect(mergeChecks.map((p) => [p.name, p.result])).toEqual([
      ['make test', 'ok'],
      ['make merged', 'red'],
      ['make merged', 'ok'],
    ])
    expect(readFileSync(join(repo, mergeChecks[1].file!), 'utf8')).toContain('red on the main line')
    // The merge steps are not builder passes: one pass per build.
    expect(foldPasses(pipeline).map((p) => [p.loopRun, p.pass])).toEqual([
      [out.builds[0].loopRun, 1],
      [out.builds[1].loopRun, 1],
    ])
  })

  test('two unblocked tickets build at once; a build that stays red parks that ticket, and the run ends at G2 on its digest when nothing else can go (#build-run-digest)', async () => {
    const { repo, first, second } = setupRun({ second: {} })
    const fake = judged([{ result: 'no luck' }])
    const r = await runCli(repo, fake, ['run', 'r1', '--cap', '2', ...FAST])
    expect(r.code).toBe(0)
    const out = JSON.parse(r.stdout)
    expect(out.end).toBe('gate')
    // #build-run-digest: the digest names each parked ticket.
    const digest = boardOf(repo).runs.get('r1')!.digest!
    expect(digest).toMatchObject({ merged: 0, parked: 2, decisions: 0 })
    // The fixture's board titles are the ticket numbers.
    expect(digest.text).toContain(`- ${first} 01 — stuck: cap`)
    expect(digest.text).toContain(`- ${second} 02 — stuck: cap`)
    // #build-parallel: neither waited for the other.
    expect(out.builds.map((b: { ticket: string }) => b.ticket).sort()).toEqual([first, second])
    // Each is parked in blocked with the stuck hold, not left in building.
    for (const id of [first, second!]) {
      // The park says which budget ran out.
      expect(boardOf(repo).tickets.get(id)).toMatchObject({
        column: 'blocked',
        passes: 2,
        heldBy: 'stuck',
        reason: 'stuck: cap: no charged pass left, 2 spent in this build, last failure: make test',
      })
    }
    expect(boardEvents(repo).at(-1)).toMatchObject({ type: 'run.ended', payload: { run: 'r1', end: 'gate' } })
  })

  test('a build that spends its free passes parks its ticket at once, with no wait and no second build (#build-watchdog)', async () => {
    const { repo, first } = setupRun({ checks: '- `exit 127`' })
    const fake = judged([{ result: 'done' }])
    // #how-test-limit-fixed: the ceiling of free passes is one, not six. The rule under test is
    // the same at any ceiling: a build that reaches it parks its ticket.
    const r = await runCli(repo, fake, ['run', 'r1', '--cap', '1', ...FAST], { WERK_MAX_UNCHARGED: '1' })
    const out = JSON.parse(r.stdout)
    expect(out.builds.map((b: { result: string; passes: number }) => [b.result, b.passes])).toEqual([['cap', 1]])
    expect(boardOf(repo).tickets.get(first)).toMatchObject({ column: 'blocked', heldBy: 'stuck' })
    expect(boardOf(repo).tickets.get(first)!.reason).toContain('the build spent its free passes on failures outside its code')
    expect(boardEvents(repo).filter((e) => e.type.startsWith('run.machine.'))).toEqual([])
  })

  test('past its budget a run starts no new build, and ends at G2 with the rest not built (#build-run-budget)', async () => {
    const { repo, second } = setupRun({ second: { blockedBy: ['r1/01'] } })
    const fake = judged([{ match: 'Ticket: First', files: { 'done.txt': 'one\n' } }])
    const r = await runCli(repo, fake, ['run', 'r1', '--budget', '0.01', ...FAST])
    const out = JSON.parse(r.stdout)
    expect(out).toMatchObject({ end: 'gate' })
    expect(out.builds.map((b: { ticket: string }) => b.ticket)).toEqual(['r1/01'])
    expect(boardOf(repo).runs.get('r1')!.gates.G2!.reason).toContain('the run budget stopped new builds')
    expect(boardOf(repo).runs.get('r1')!.digest!.text).toContain(`- ${second} 02 — ready`)
  })

  test('a stuck ticket stops only the tickets that need it; the others still build and merge (#build-stuck-park)', async () => {
    const repo = makeRepo({ Makefile: MAKE })
    writeLog(repo, [
      { id: 'root', body: 'The root decision.' },
      { id: 'kid', parent: 'root', body: 'Kid body.' },
    ])
    const bad = planTicket(repo, { num: '01', text: ticket({ title: 'Bad', cites: 'kid', stories: '1' }), spec: SPEC })
    const needsBad = planTicket(repo, { num: '02', text: ticket({ title: 'Needs bad', cites: 'kid', stories: '2' }), blockedBy: [bad] })
    const good = planTicket(repo, { num: '03', text: ticket({ title: 'Good', cites: 'kid', stories: '3' }) })
    const fake = judged([
      { match: 'Ticket: Good', files: { 'done.txt': 'good\n' } },
      { match: 'Ticket: Bad', result: 'no luck' },
    ])
    const r = await runCli(repo, fake, ['run', 'r1', '--cap', '1', ...FAST])
    expect(r.code).toBe(0)
    const out = JSON.parse(r.stdout)
    expect(out.end).toBe('gate')
    expect(boardOf(repo).runs.get('r1')!.digest!.text).toContain(
      `- ${bad} 01 — stuck: cap: no charged pass left, 1 spent in this build, last failure: make test; 1 ticket(s) wait on it: ${needsBad}`,
    )
    expect(out.merges).toEqual([expect.objectContaining({ ticket: good, green: true })])
    const b = boardOf(repo)
    expect(b.tickets.get(good)).toMatchObject({ column: 'done' })
    expect(b.tickets.get(bad)).toMatchObject({ column: 'blocked', heldBy: 'stuck' })
    expect(b.tickets.get(needsBad)).toMatchObject({ column: 'blocked', openBlockers: [bad] })
    expect(boardEvents(repo).some((e) => e.type === 'ticket.build.started' && (e.payload as { id: string }).id === needsBad)).toBe(false)
  })

  test('a second werk run on a run that a live one holds is refused', async () => {
    const { repo } = setupRun()
    // The test runner itself is a live process: it stands in for the holding run.
    appendFileSync(
      join(repo, '.werk', 'board.jsonl'),
      JSON.stringify({ seq: 999, at: '', actor: 'agent', type: 'run.started', payload: { run: 'r1', pid: process.pid } }) + '\n',
    )
    const r = await runCli(repo, fakeClaude([]), ['run', 'r1', ...FAST])
    expect(r.code).toBe(1)
    expect(JSON.parse(r.stdout)).toMatchObject({ end: 'error', detail: `werk run r1 is already running (pid ${process.pid})` })
  })

  test('a ticket that a failed set check holds stays blocked after its blockers merge (#build-parallel)', async () => {
    const { repo, second } = setupRun({ second: { blockedBy: ['r1/01'] } })
    const hold = { id: second, to: 'blocked', reason: 'set check blocked_by failed: x', check: 'blocked_by' }
    appendFileSync(
      join(repo, '.werk', 'board.jsonl'),
      JSON.stringify({ seq: 999, at: '', actor: 'agent', type: 'ticket.moved', payload: hold }) + '\n',
    )
    const fake = judged([{ match: 'Ticket: First', files: { 'done.txt': 'one\n' } }])
    const r = await runCli(repo, fake, ['run', 'r1', ...FAST])
    expect(JSON.parse(r.stdout)).toMatchObject({ end: 'gate' })
    expect(boardOf(repo).runs.get('r1')!.digest!.text).toContain(`- ${second} 02 — blocked`)
    expect(boardEvents(repo).some((e) => e.type === 'ticket.build.started' && (e.payload as { id: string }).id === second)).toBe(false)
  })

  test('a red check on a tree no pass checked moves nothing, and the ticket goes on from its own work (#build-merge-red)', async () => {
    const flag = join(mkdtempSync(join(tmpdir(), 'werk-flag-')), 'moved')
    // `make move` moves the main line once, during a pass's checks, so the merge queue makes a
    // tree that no pass checked. `make merged` is red there until the ticket holds fix.txt.
    const { repo, first } = setupRun({ checks: '- `make test`\n- `make move`\n- `make merged`' })
    appendFileSync(
      join(repo, 'Makefile'),
      `move:\n\t@test -f "$(FLAG)" || (touch "$(FLAG)" && cd "$(REPO)" && echo x > other.txt && git add other.txt && git commit -q -m "another ticket merged first")\n`,
    )
    writeFileSync(
      join(repo, 'Makefile'),
      readFileSync(join(repo, 'Makefile'), 'utf8').replace('test -f "$(FLAG)" || (echo "red', 'test -f fix.txt || (echo "red'),
    )
    git(repo, 'commit', '-q', '-am', 'the checks')
    const fake = judged([
      { match: 'a check failed on the tree', files: { 'fix.txt': 'fixed\n' } },
      { match: 'Ticket: First', files: { 'done.txt': 'one\n' } },
    ])
    const r = await runCli(repo, fake, ['run', 'r1', ...FAST], { FLAG: flag, REPO: repo })
    expect(r.code).toBe(0)
    const out = JSON.parse(r.stdout)
    expect(out.merges.map((m: { green: boolean }) => m.green)).toEqual([false, true])

    const merges = boardEvents(repo)
      .filter((e) => e.type === 'ticket.merge')
      .map((e) => e.payload as { green: boolean; cmd?: string; conflict?: boolean; branch?: string })
    expect(merges[0]).toMatchObject({ green: false, cmd: 'make merged' })
    expect(merges[0].conflict).toBeUndefined()
    // The next builder gets every red check of the merge, and the file of its whole output.
    const prompt = fake.calls().find((c) => c.prompt.includes('a check failed on the tree'))!.prompt
    expect(prompt).toContain('Command: `make merged` (exit 2).')
    const output = prompt.match(/Full output: `([^`]*merge-\d+-2\.txt)`/)![1]!
    expect(readFileSync(output, 'utf8')).toContain('red on the main line')
    expect(prompt).toContain('merge-<s>-<m>.txt')
    const reasons = boardEvents(repo)
      .filter((e) => e.type === 'ticket.moved' && (e.payload as { to: string }).to === 'building')
      .map((e) => (e.payload as { reason?: string }).reason)
    expect(reasons).toContain('red on the merged tree, main did not move: make merged (exit 2)')
    // The second build holds the first build's commits, and the main line holds all of it.
    expect(git(repo, 'merge-base', '--is-ancestor', merges[0].branch!, 'main')).toBe('')
    expect(git(repo, 'show', 'main:done.txt')).toBe('one')
    expect(git(repo, 'show', 'main:other.txt')).toBe('x')
    expect(git(repo, 'show', 'main:fix.txt')).toBe('fixed')
    // Refused, not merged: no follow-up is filed.
    expect(boardEvents(repo).some((e) => e.type === 'ticket.planned' && (e.payload as { followUpOf?: string }).followUpOf === first)).toBe(
      false,
    )
  })

  test('a local change in the checkout of main that blocks the fast-forward moves nothing and stops the run', async () => {
    const { repo, first } = setupRun()
    const fake = judged([{ match: 'Ticket: First', files: { 'done.txt': 'one\n' } }])
    // A person's file in the checkout of main, where the ticket's file would land.
    writeFileSync(join(repo, 'done.txt'), 'a person is editing this\n')
    const before = git(repo, 'rev-parse', 'main')
    const r = await runCli(repo, fake, ['run', 'r1', ...FAST])
    expect(r.code).toBe(1)
    const out = JSON.parse(r.stdout)
    expect(out.end).toBe('checkout')
    expect(out.detail).toContain(`${first} is green, but main is checked out at ${realpathSync(repo)}`)
    expect(out.detail).toContain('done.txt')
    expect(out.merges).toEqual([{ ticket: first, green: false, detail: out.detail }])
    // Nothing moved, and no red merge is recorded: the fault is not the ticket's own. The stop
    // returns it to ready (#build-column-live).
    expect(git(repo, 'rev-parse', 'main')).toBe(before)
    expect(readFileSync(join(repo, 'done.txt'), 'utf8')).toBe('a person is editing this\n')
    expect(boardEvents(repo).some((e) => e.type === 'ticket.merge')).toBe(false)
    expect(boardOf(repo).tickets.get(first)).toMatchObject({ column: 'ready', loopStop: 'checkout' })
    expect(boardEvents(repo).at(-1)).toMatchObject({ type: 'run.ended', payload: { run: 'r1', end: 'checkout', detail: out.detail } })
    expect(git(repo, 'worktree', 'list').split('\n')).toHaveLength(1)
  })

  test('a run with no main line is refused before any agent call (#werk-base-branch)', async () => {
    const { repo } = setupRun()
    git(repo, 'branch', '-m', 'main', 'trunk')
    const fake = fakeClaude([])
    const r = await runCli(repo, fake, ['run', 'r1', ...FAST])
    expect(r.code).toBe(1)
    expect(JSON.parse(r.stdout)).toMatchObject({ end: 'error', detail: 'no main line branch main' })
    expect(fake.calls()).toHaveLength(0)
    expect(boardEvents(repo).some((e) => e.type === 'run.started' || e.type === 'ticket.build.started')).toBe(false)
  })

  test('a run with no tickets is an error before any agent call', async () => {
    const { repo } = setupRun()
    const fake = fakeClaude([])
    const r = await runCli(repo, fake, ['run', 'nope', ...FAST])
    expect(r.code).toBe(1)
    expect(JSON.parse(r.stdout)).toMatchObject({ end: 'error' })
    expect(fake.calls()).toHaveLength(0)
  })
})

describe('werk run: the held-out set (#val-heldout, #val-stage)', () => {
  const STEPS = `Scenario: the list shows
Given the app is open
When the user opens the list
Then the list shows every item

Scenario: an item is kept
Given the app is open
When the user adds an item
Then the item is still there after a restart`
  const verdicts = (second: string) =>
    JSON.stringify([
      { id: '01.1', result: 'pass', detail: 'ok' },
      { id: '01.2', result: second, detail: 'the item is gone after a restart' },
    ])

  test("a ticket's own red step goes back to its builder with the step and what the test saw; the steps never reach the main line (#val-heldout-own)", async () => {
    const { repo, first } = setupRun()
    const fake = judged([
      { match: 'You are the step author', result: STEPS },
      // On the candidate of pass 1: step 2 red. On the base: step 1 red, so its test is proven.
      // On the candidate of pass 2: both green. At the end, as evidence: both green.
      { match: 'You are the binder', times: 1, result: verdicts('fail'), files: { '.werk-heldout/list.test.ts': 'test code' } },
      { match: 'You are the binder', result: verdicts('pass') },
      { match: 'Ticket: First', files: { 'done.txt': 'one\n' } },
    ])
    const r = await runCli(repo, fake, ['run', 'r1', ...FAST])
    expect(r.code).toBe(0)
    expect(JSON.parse(r.stdout).end).toBe('gate')

    // The steps live outside every worktree, and never on the main line.
    expect(readJsonl(join(repo, '.werk', 'board.jsonl')).find((e) => e.type === 'ticket.steps').payload).toMatchObject({
      id: first,
      count: 2,
      file: '.werk/heldout/r1/01.steps.md',
    })
    expect(git(repo, 'ls-tree', '-r', '--name-only', 'main')).not.toContain('steps')
    expect(git(repo, 'ls-tree', '-r', '--name-only', 'main')).not.toContain('.werk-heldout')

    // The build's pass 1 was red on the step; pass 2 went green. No follow-up was filed.
    const passes = foldPasses(readJsonl<PipelineEvent>(join(repo, '.werk', 'pipeline.jsonl'))).filter((p) => p.ticket === first)
    expect(passes.map((p) => [p.green, p.failure])).toEqual([
      [false, 'check'],
      [true, undefined],
    ])
    expect([...boardOf(repo).tickets.values()].filter((t) => t.followUpOf)).toEqual([])
    // #val-heldout-feedback: the builder gets the failed step word for word and what the test
    // saw, and neither the other step nor the test code.
    const builder = fake.calls().find((c) => c.prompt.includes('You are pass 2 of'))!.prompt
    expect(builder).toContain('Command: `held-out step 01.2`')
    expect(builder).toContain(
      'When the user adds an item\nThen the item is still there after a restart\n\nWhat the test saw: the item is gone after a restart',
    )
    expect(builder).not.toContain('the list shows every item')
    expect(builder).not.toContain('test code')
    // The whole set ran once more at the end, as evidence, and it is green.
    expect(
      boardEvents(repo)
        .filter((e) => e.type === 'ticket.heldout')
        .map((e) => e.payload),
      // The commit and the green steps of a final run say since when a later red step is red.
    ).toEqual([{ id: first, green: true, commit: git(repo, 'rev-parse', 'main'), passed: ['01.1', '01.2'] }])
  })

  test('a step whose test passes on the base commit too tests nothing new, and leaves the gate (#val-heldout-own)', async () => {
    const { repo, first } = setupRun()
    const fake = judged([
      { match: 'You are the step author', result: STEPS },
      { match: 'You are the binder', result: verdicts('pass') },
      { match: 'Ticket: First', files: { 'done.txt': 'one\n' } },
    ])
    await runCli(repo, fake, ['run', 'r1', ...FAST])
    const [pass] = foldPasses(readJsonl<PipelineEvent>(join(repo, '.werk', 'pipeline.jsonl'))).filter((p) => p.ticket === first)
    // Green on the candidate; green on the base too, so neither test is proven.
    expect(pass.ownSteps).toEqual([
      { id: '01.1', result: 'pass', out: 'vacuous' },
      { id: '01.2', result: 'pass', out: 'vacuous' },
    ])
  })

  test('a step red on two passes in a row leaves the gate, whatever its output, so the ticket merges, and the digest shows the step (#val-heldout-own)', async () => {
    const { repo, first } = setupRun()
    const red = (detail: string) =>
      JSON.stringify([
        { id: '01.1', result: 'pass', detail: 'ok' },
        { id: '01.2', result: 'fail', detail },
      ])
    const fake = judged([
      { match: 'You are the step author', result: STEPS },
      { match: 'You are the binder', times: 1, result: red('the item is gone after a restart') },
      { match: 'You are the binder', result: red('the list is empty after the restart') },
      { match: 'Ticket: First', files: { 'done.txt': 'one\n' } },
      { role: 'arbiter', result: '{"verdict": "test", "why": "the test reads the wrong list"}' },
    ])
    const r = await runCli(repo, fake, ['run', 'r1', ...FAST])
    expect(JSON.parse(r.stdout).end).toBe('gate')
    expect(boardOf(repo).tickets.get(first)!.column).toBe('done')
    // #val-heldout-final-sort: the judge reads the final run's red step and names its cause.
    const text = boardOf(repo).runs.get('r1')!.digest!.text
    expect(text).toContain('- a fault in the test, 1 step: the test reads the wrong list')
    expect(text).toContain('  - red: 01.2 an item is kept')
    // One judge for the second red of the build, one for the final run.
    expect(fake.calls().filter((c) => c.prompt.includes('A held-out step is red'))).toHaveLength(2)
    // #val-heldout-final-followup: a group that is not a product defect files nothing.
    expect([...boardOf(repo).tickets.values()].filter((t) => t.followUpOf)).toEqual([])
  })

  test('a product group of the final run files one follow-up that carries its steps, and a step red again files nothing (#val-heldout-final-followup)', async () => {
    const { repo, first } = setupRun()
    const red = JSON.stringify([
      { id: '01.1', result: 'pass', detail: 'ok' },
      { id: '01.2', result: 'fail', detail: 'the list is empty after the restart' },
    ])
    const fake = judged([
      { match: 'You are the step author', result: STEPS },
      { match: 'You are the binder', result: red },
      { match: 'Ticket: First', files: { 'done.txt': 'one\n' } },
      { match: 'failed user path', files: { 'fix.txt': 'fixed\n' } },
      // In the build the judge blames the test, so the ticket merges; the final run finds a fault.
      { role: 'arbiter', times: 1, result: '{"verdict": "test", "why": "the test reads the wrong list"}' },
      { role: 'arbiter', result: '{"verdict": "product", "why": "the list is not saved"}' },
    ])
    const r = await runCli(repo, fake, ['run', 'r1', ...FAST, '--cap', '2'])
    expect(JSON.parse(r.stdout).end).toBe('gate')
    expect(boardOf(repo).tickets.get(first)!.column).toBe('done')
    // One follow-up, under the source ticket, carrying the red step.
    const followUps = [...boardOf(repo).tickets.values()].filter((t) => t.followUpOf)
    expect(followUps.map((t) => [t.followUpOf, t.steps])).toEqual([[first, ['01.2']]])
    const [f] = followUps
    expect(boardEvents(repo).find((e) => e.type === 'ticket.heldout')!.payload).toMatchObject({ id: first, followUps: [f.id] })
    // Its builder got the step word for word; its merge gate ran the step, red each time, so it
    // used its cap and parked. No merge ran the set again, and no second follow-up was filed.
    expect(
      fake.calls().some((c) => c.prompt.includes('failed user path') && c.prompt.includes('Then the item is still there after a restart')),
    ).toBe(true)
    expect(boardOf(repo).tickets.get(f.id)!.column).toBe('blocked')
    expect(boardOf(repo).runs.get('r1')!.digest!.text).toContain(`Follow-ups filed for the product defects: ${f.id}`)
    // A whole source build plus a follow-up that uses its cap of two passes.
  })

  test('a parked follow-up that no builder had does not hold its step back: the final run files it again', async () => {
    const { repo, first } = setupRun()
    const red = JSON.stringify([
      { id: '01.1', result: 'pass', detail: 'ok' },
      { id: '01.2', result: 'fail', detail: 'the list is empty after the restart' },
    ])
    const fake = judged([
      { match: 'You are the step author', result: STEPS },
      { match: 'You are the binder', result: red },
      { match: 'Ticket: First', files: { 'done.txt': 'one\n' } },
      { match: 'failed user path', files: { 'fix.txt': 'fixed\n' } },
      { role: 'arbiter', times: 1, result: '{"verdict": "test", "why": "the test reads the wrong list"}' },
      { role: 'arbiter', result: '{"verdict": "product", "why": "the list is not saved"}' },
    ])
    // A follow-up with the step, refused by the ticket checks before any build.
    const boardPath = join(repo, '.werk', 'board.jsonl')
    writeFileSync(join(repo, '.werk', 'tickets', 'r1', '02.md'), `## What to build\n\n${STEPS.split('\n\n')[1]}\n`)
    appendBoard(
      'ticket.planned',
      {
        id: 'r1/02',
        run: 'r1',
        file: '.werk/tickets/r1/02.md',
        title: 'Parked',
        blockedBy: [],
        followUpOf: first,
        steps: ['01.2'],
      },
      { path: boardPath },
    )
    appendBoard('ticket.moved', { id: 'r1/02', to: 'blocked', reason: 'stuck: too long', check: 'stuck' }, { path: boardPath })
    await runCli(repo, fake, ['run', 'r1', ...FAST, '--cap', '2'])
    const followUps = [...boardOf(repo).tickets.values()].filter((t) => t.followUpOf)
    expect(followUps.map((t) => [t.id, t.steps])).toEqual([
      ['r1/02', ['01.2']],
      ['r1/03', ['01.2']],
    ])
    expect(boardEvents(repo).find((e) => e.type === 'ticket.heldout')!.payload).toMatchObject({ followUps: ['r1/03'] })
  })

  const ONE = `Scenario: an item is kept
Given the app is open
When the user adds an item
Then the item is still there after a restart`
  const one = (result: string) => JSON.stringify([{ id: '01.1', result, detail: 'the item is gone after a restart' }])
  /** One step, red on the first two passes of the build and green after. */
  const redTwice = (ruling: object, more: FakeRule[] = []) =>
    judged([
      ...more,
      { match: 'You are the step author', result: ONE },
      { match: 'You are the binder', times: 2, result: one('fail') },
      { match: 'You are the binder', result: one('pass') },
      { match: 'Ticket: First', files: { 'done.txt': 'one\n' } },
      { role: 'arbiter', result: JSON.stringify(ruling) },
    ])
  const CARD = 'The list is kept in memory only, and is empty after a restart.'
  const judgedEvents = (repo: string) =>
    boardEvents(repo)
      .filter((e) => e.type === 'ticket.step-judged')
      .map((e) => (e.payload as { action: string }).action)
  const passesOf = (repo: string, id: string) =>
    foldPasses(readJsonl<PipelineEvent>(join(repo, '.werk', 'pipeline.jsonl'))).filter((p) => p.ticket === id)

  test('a product fault leaves the gate, the ticket merges, and one follow-up carries the step (#val-heldout-own-leaves)', async () => {
    const { repo, first } = setupRun()
    const fake = redTwice({ verdict: 'product', why: 'SECRET the test calls store.save()' }, [
      { match: 'failed user path', files: { 'fix.txt': 'fixed\n' } },
    ])
    const r = await runCli(repo, fake, ['run', 'r1', ...FAST, '--cap', '2'])
    expect(JSON.parse(r.stdout).end).toBe('gate')
    // Red on pass 1 fails it. Red again on pass 2, the last of the cap, holds nothing.
    expect(passesOf(repo, first).map((p) => p.green)).toEqual([false, true])
    expect(boardOf(repo).tickets.get(first)!.column).toBe('done')
    const followUps = [...boardOf(repo).tickets.values()].filter((t) => t.followUpOf)
    expect(followUps.map((t) => [t.followUpOf, t.steps, t.blockedBy, t.column])).toEqual([[first, ['01.1'], [first], 'done']])
    const [f] = followUps as [(typeof followUps)[number]]
    // It waited for its source to merge.
    const ev = boardEvents(repo)
    const at = (type: string, id: string) => ev.findIndex((e) => e.type === type && (e.payload as { id: string }).id === id)
    expect(at('ticket.build.started', f.id)).toBeGreaterThan(at('ticket.merge', first))
    // The judge of a build reads the map from a folder of card files, outside its worktree.
    expect(fake.calls().find((c) => c.role === 'arbiter')!.argv).toContain('--add-dir')
    // The follow-up's builder gets the step, and not what the judge wrote.
    const builder = fake.calls().find((c) => c.prompt.includes('failed user path'))!.prompt
    expect(builder).toContain('Then the item is still there after a restart')
    expect(builder).not.toContain('SECRET')
    expect(judgedEvents(repo)).toEqual(['product'])
    expect(boardOf(repo).runs.get('r1')!.digest!.text).toContain(
      `- ${first} step 01.1 an item is kept — product — SECRET the test calls store.save() — follow-up ${f.id}`,
    )
  })

  test('the follow-up is filed once, though the pass fails on its review and the ticket is built again', async () => {
    const { repo, first } = setupRun()
    const finding = JSON.stringify([{ area: 'design', severity: 'HIGH', impact: 'still wrong' }])
    // The step stays red for good. The one review finding fails the pass that filed the follow-up.
    const fake = fakeClaude([
      JUDGES[0]!,
      { role: 'reviewer', times: 1, result: finding },
      JUDGES[1]!,
      { match: 'You are the step author', result: ONE },
      { match: 'You are the binder', result: one('fail') },
      { match: 'failed user path', files: { 'fix.txt': 'fixed\n' } },
      { match: 'Ticket: First', files: { 'done.txt': 'one\n' } },
      { role: 'arbiter', result: '{"verdict": "product", "why": "not saved"}' },
    ])
    await runCli(repo, fake, ['run', 'r1', ...FAST, '--cap', '2'])
    expect(boardOf(repo).tickets.get(first)!.column).toBe('blocked')
    const followUps = () => [...boardOf(repo).tickets.values()].filter((t) => t.followUpOf === first)
    expect(followUps().map((t) => [t.steps, t.column])).toEqual([[['01.1'], 'blocked']])
    appendBoard('ticket.moved', { id: first, to: 'ready' }, { path: join(repo, '.werk', 'board.jsonl') })
    await runCli(repo, fake, ['run', 'r1', ...FAST, '--cap', '3'])
    expect(boardOf(repo).tickets.get(first)!.column).toBe('done')
    // One follow-up and one judge ruling: the second build of the ticket did not run the step, and
    // neither the follow-up's red merge gate nor the final run filed another.
    expect(followUps().map((t) => t.steps)).toEqual([['01.1']])
    expect([...boardOf(repo).tickets.values()].filter((t) => t.followUpOf)).toHaveLength(1)
    expect(judgedEvents(repo)).toEqual(['product'])
  })

  test('a wrong test is written again in the build, and a green new test keeps the step in the gate (#val-heldout-judge-wrong-test)', async () => {
    const { repo, first } = setupRun()
    const red = JSON.stringify([
      { id: '01.1', result: 'pass', detail: 'ok' },
      { id: '01.2', result: 'fail', detail: 'the list is empty' },
    ])
    const fake = judged([
      { match: 'You are the step author', result: STEPS },
      {
        match: 'the test was wrong',
        // Red on the base, where done.txt is missing, so the new test is proven.
        files: { '.werk-heldout/kept.sh': 'test -f done.txt\n', '.werk-heldout/commands.json': '{"01.2": "sh .werk-heldout/kept.sh"}' },
        result: JSON.stringify([{ id: '01.2', result: 'pass', detail: 'the item is kept' }]),
      },
      { match: 'You are the binder', result: red },
      { match: 'Ticket: First', files: { 'done.txt': 'one\n' } },
      { role: 'arbiter', result: '{"verdict": "test", "why": "the test reads the wrong list"}' },
    ])
    const r = await runCli(repo, fake, ['run', 'r1', ...FAST])
    expect(JSON.parse(r.stdout).end).toBe('gate')
    expect(passesOf(repo, first).at(-1)!.ownSteps).toContainEqual({ id: '01.2', result: 'pass', proven: true })
    const text = boardOf(repo).runs.get('r1')!.digest!.text
    expect(text).toContain(`## Held-out tests written again\n\n- ${first} step 01.2 an item is kept — green`)
  })

  test('a step that a quoted card rules out is rewritten, runs again on the same candidate, and the digest lists it', async () => {
    const { repo, first } = setupRun({ kid: CARD })
    const fake = redTwice({ verdict: 'step', why: 'the card keeps nothing', card: 'kid', quote: CARD }, [
      { match: 'Your earlier scenario', result: ONE.replace('is still there', 'is gone') },
    ])
    const r = await runCli(repo, fake, ['run', 'r1', ...FAST, '--cap', '4'])
    expect(JSON.parse(r.stdout).end).toBe('gate')
    expect(passesOf(repo, first).map((p) => p.green)).toEqual([false, true])
    expect(readFileSync(join(repo, '.werk', 'heldout', 'r1', '01.steps.md'), 'utf8')).toContain('Then the item is gone after a restart')
    expect(judgedEvents(repo)).toEqual(['rewritten'])
    const text = boardOf(repo).runs.get('r1')!.digest!.text
    expect(text).toContain('## Held-out steps the judge rewrote or dropped')
    expect(text).toContain(`- ${first} step 01.1 an item is kept — rewritten: #kid says "${CARD}" — the card keeps nothing`)
  })

  test("where no card settles a step, the judge's pick is a decision of the run that the follow-up's builder holds to", async () => {
    const { repo, first } = setupRun()
    const pick = {
      question: 'Is an item kept?',
      rule: 'An item is kept after a restart.',
      options: [
        { label: 'kept', why: 'no loss' },
        { label: 'not kept', why: 'less code' },
      ],
      chosen: 'kept',
    }
    const fake = redTwice({ verdict: 'product', why: 'no card says it', pick }, [
      { match: 'failed user path', files: { 'fix.txt': 'fixed\n' } },
    ])
    const r = await runCli(repo, fake, ['run', 'r1', ...FAST, '--cap', '2'])
    expect(JSON.parse(r.stdout).end).toBe('gate')
    expect(boardOf(repo).tickets.get(first)!.column).toBe('done')
    const [d, ...more] = boardOf(repo)
      .tickets.get(first)!
      .decisions.filter((x) => x.source === 'heldout')
    expect(more).toEqual([])
    expect(d).toMatchObject({ rule: pick.rule, chosen: 'kept', by: 'arbiter' })
    expect(d!.blocking).toBeUndefined()
    expect(fake.calls().find((c) => c.prompt.includes('failed user path'))!.prompt).toContain('An item is kept after a restart')
    const text = boardOf(repo).runs.get('r1')!.digest!.text
    expect(text).toContain(`- ${first} ${d!.decision}: ${pick.rule}`)
  })

  test('cards that disagree become one question for the person, and the ticket merges', async () => {
    const { repo, first } = setupRun()
    const fake = redTwice({ verdict: 'question', why: 'two cards disagree', question: 'Is an item kept?' })
    const r = await runCli(repo, fake, ['run', 'r1', ...FAST, '--cap', '4'])
    expect(JSON.parse(r.stdout).end).toBe('gate')
    const t = boardOf(repo).tickets.get(first)!
    expect(t.column).toBe('done')
    expect(t.decisions).toMatchObject([{ source: 'heldout', blocking: true, rule: 'Is an item kept?' }])
    const text = boardOf(repo).runs.get('r1')!.digest!.text
    const questions = text.slice(text.indexOf('## Questions only you can answer'))
    expect(questions).toContain('Held-out step 01.1 an item is kept: Is an item kept?')
  })

  test('a red step green on its second run passes the pass, and the pass record and the digest list it as flaky (#val-heldout-own-rerun)', async () => {
    const { repo, first } = setupRun()
    const fake = judged([
      { match: 'You are the step author', result: STEPS },
      {
        match: 'You are the binder',
        times: 1,
        files: {
          '.werk-heldout/one.sh': 'exit 0\n',
          '.werk-heldout/two.sh': 'echo the item shows\n',
          '.werk-heldout/commands.json': JSON.stringify({ '01.1': 'sh .werk-heldout/one.sh', '01.2': 'sh .werk-heldout/two.sh' }),
        },
        result: verdicts('fail'),
      },
      { match: 'You are the binder', result: verdicts('pass') },
      { match: 'Ticket: First', files: { 'done.txt': 'one\n' } },
    ])
    const r = await runCli(repo, fake, ['run', 'r1', ...FAST])
    expect(JSON.parse(r.stdout).end).toBe('gate')
    const passes = foldPasses(readJsonl<PipelineEvent>(join(repo, '.werk', 'pipeline.jsonl'))).filter((p) => p.ticket === first)
    expect(passes).toHaveLength(1)
    expect(passes[0]).toMatchObject({ green: true, flakySteps: ['01.2'] })
    expect((passes[0].ownSteps as Array<{ id: string; flaky?: boolean }>).find((s) => s.id === '01.2')).toMatchObject({
      result: 'pass',
      flaky: true,
    })
    expect(boardOf(repo).tickets.get(first)!.column).toBe('done')
    expect(boardOf(repo).runs.get('r1')!.digest!.text).toContain(`## Flaky held-out steps`)
    expect(boardOf(repo).runs.get('r1')!.digest!.text).toContain(`- ${first} step 01.2 — pass 1`)
  })

  test('a green pass tries its not-run steps once more before the merge, and a step red on that try fails the pass (#val-heldout-notrun-before-merge)', async () => {
    const { repo, first } = setupRun()
    const fake = judged([
      { match: 'You are the step author', result: STEPS },
      // Pass 1: step 2 is not run on the candidate, and step 1 passes there and on the base.
      { match: 'You are the binder', times: 2, result: verdicts('binder-error') },
      // The extra try before the merge: a fresh binder runs step 2, and it is red.
      { match: 'You are the binder', times: 1, result: '[{"id": "01.2", "result": "fail", "detail": "the item is gone after a restart"}]' },
      { match: 'You are the binder', result: verdicts('pass') },
      { match: 'Ticket: First', files: { 'done.txt': 'one\n' } },
    ])
    const r = await runCli(repo, fake, ['run', 'r1', ...FAST])
    expect(JSON.parse(r.stdout).end).toBe('gate')
    const passes = foldPasses(readJsonl<PipelineEvent>(join(repo, '.werk', 'pipeline.jsonl'))).filter((p) => p.ticket === first)
    expect(passes.map((p) => [p.green, p.failure])).toEqual([
      [false, 'check'],
      [true, undefined],
    ])
    expect(passes[0].ownSteps).toEqual([
      { id: '01.1', result: 'pass', out: 'vacuous' },
      { id: '01.2', result: 'fail' },
    ])
    expect(passes[0].notRunSteps).toBeUndefined()
    // The extra try ran once, on the candidate of pass 1, in a session of its own.
    const sessions = join(repo, '.werk', 'runs', 'r1-heldout')
    expect(existsSync(join(sessions, 'binder-own-01-1-retry.jsonl'))).toBe(true)
    expect(existsSync(join(sessions, 'binder-own-01-2-retry.jsonl'))).toBe(false)
    expect(fake.calls().find((c) => c.prompt.includes('You are pass 2 of'))!.prompt).toContain('Command: `held-out step 01.2`')
    expect(boardOf(repo).tickets.get(first)!.column).toBe('done')
    expect(boardOf(repo).runs.get('r1')!.digest!.text).not.toContain('not run before the merge')
  })

  describe('a step written before its source card changed (#val-heldout-fresh)', () => {
    /** Steps of ticket 01 written before the run, from an older wording of #kid. */
    const staleSteps = (repo: string, sources: string | undefined) => {
      mkdirSync(join(repo, '.werk', 'heldout', 'r1'), { recursive: true })
      writeFileSync(join(repo, '.werk', 'heldout', 'r1', '01.steps.md'), STEPS + '\n')
      if (sources) writeFileSync(join(repo, '.werk', 'heldout', 'r1', '01.sources.json'), sources)
    }

    test('is rewritten by the step author from the current card before the set runs', async () => {
      const { repo, first } = setupRun()
      staleSteps(repo, JSON.stringify({ kid: 'an-old-print' }))
      const kept = STEPS.split('\n\n')[0]
      const fake = judged([
        { match: 'Your earlier scenarios', result: kept },
        { match: 'You are the binder', result: JSON.stringify([{ id: '01.1', result: 'pass', detail: 'ok' }]) },
        { match: 'Ticket: First', files: { 'done.txt': 'one\n' } },
      ])
      const r = await runCli(repo, fake, ['run', 'r1', ...FAST])
      expect(JSON.parse(r.stdout).end).toBe('gate')
      const rewrite = fake.calls().find((c) => c.prompt.includes('Your earlier scenarios'))!.prompt
      expect(rewrite).toContain('these cards changed or went: #kid')
      expect(rewrite).toContain('Kid body.')
      expect(rewrite).toContain('Then the item is still there after a restart')
      // The dropped step does not run, and the steps now record the current card.
      expect(fake.calls().find((c) => c.prompt.includes('You are the binder'))!.prompt).not.toContain('### 01.2')
      expect(readFileSync(join(repo, '.werk', 'heldout', 'r1', '01.steps.md'), 'utf8')).toBe(kept + '\n')
      expect(JSON.parse(readFileSync(join(repo, '.werk', 'heldout', 'r1', '01.sources.json'), 'utf8')).kid).not.toBe('an-old-print')
      expect(boardEvents(repo).find((e) => e.type === 'ticket.steps')!.payload).toMatchObject({ id: first, count: 1, rewritten: ['kid'] })
      // A step author that writes the steps with the ticket records their sources itself, so
      // the next run rewrites nothing.
      expect(fake.calls().filter((c) => c.prompt.includes('Your earlier scenarios'))).toHaveLength(1)
    })

    test('does not run, and files no follow-up, while the step author cannot rewrite it', async () => {
      const { repo, first } = setupRun()
      staleSteps(repo, undefined)
      const fake = judged([
        { match: 'Your earlier scenarios', result: 'I cannot tell.' },
        { match: 'You are the binder', result: verdicts('fail') },
        { match: 'Ticket: First', files: { 'done.txt': 'one\n' } },
      ])
      const r = await runCli(repo, fake, ['run', 'r1', ...FAST])
      // #build-run-digest: a held-out set that is not green is evidence at G2, not a stop.
      expect(JSON.parse(r.stdout).end).toBe('gate')
      expect(fake.calls().some((c) => c.prompt.includes('You are the binder'))).toBe(false)
      const heldout = boardEvents(repo).find((e) => e.type === 'ticket.heldout')!.payload as {
        green: boolean
        binderErrors: string[]
        followUps?: string[]
      }
      expect(heldout).toMatchObject({ id: first, green: false })
      expect(heldout.followUps).toBeUndefined()
      expect(heldout.binderErrors[0]).toBe(
        '01.1 the list shows: a source card changed, and the step author could not rewrite it: the step author wrote no Given/When/Then scenario',
      )
    })
  })

  test('the step author runs beside the builder, with no tools and outside the worktree', async () => {
    const { repo } = setupRun()
    const fake = judged([
      { match: 'You are the step author', result: STEPS, hangMs: 300 },
      { match: 'You are the binder', result: verdicts('pass') },
      { match: 'Ticket: First', files: { 'done.txt': 'one\n' }, hangMs: 300 },
    ])
    await runCli(repo, fake, ['run', 'r1', ...FAST])
    const calls = fake.calls()
    const author = calls.findIndex((c) => c.prompt.includes('You are the step author'))
    const grader = calls.findIndex((c) => c.prompt.includes('You are the grader'))
    expect(author).toBeGreaterThan(-1)
    expect(author).toBeLessThan(grader)
    expect(calls[author].argv.slice(-2)).toEqual(['--tools', ''])
    expect(calls[author].cwd).toContain(join('.werk', 'heldout', 'r1'))
    expect(calls[author].prompt).toContain('List, end to end.'.replace('List', 'First'))
    // The builder's brief holds no step.
    expect(calls.find((c) => c.prompt.includes('You are pass'))!.prompt).not.toContain('Scenario:')
  })

  test('a binder that changes the product voids its report; a binder error files no follow-up, and the digest shows it at G2', async () => {
    const { repo } = setupRun()
    const fake = judged([
      { match: 'You are the step author', result: STEPS },
      { match: 'You are the binder', times: 1, result: verdicts('pass'), files: { 'done.txt': 'patched by the binder\n' } },
      { match: 'You are the binder', result: verdicts('binder-error') },
      { match: 'Ticket: First', files: { 'done.txt': 'one\n' } },
    ])
    const r = await runCli(repo, fake, ['run', 'r1', ...FAST])
    const out = JSON.parse(r.stdout)
    expect(out.end).toBe('gate')
    expect(boardOf(repo).runs.get('r1')!.digest!.text).toContain('- not run: 01.2 an item is kept: the item is gone after a restart')
    // The binder of the ticket's own steps patched the product: its whole report is void, so
    // neither step ran on the candidate. The pass was green, so a fresh binder tried both once more
    // before the merge (#val-heldout-notrun-before-merge): step 1 passed, step 2 stayed not run and
    // did not hold the merge. The evidence run at the end could not bind step 2.
    const [pass] = foldPasses(readJsonl<PipelineEvent>(join(repo, '.werk', 'pipeline.jsonl'))).filter((p) => p.ticket === 'r1/01')
    expect((pass.ownSteps as Array<{ result: string }>).map((s) => s.result)).toEqual(['pass', 'binder-error'])
    expect(pass).toMatchObject({ green: true, notRunSteps: ['01.2'] })
    expect(boardOf(repo).runs.get('r1')!.digest!.text).toContain('## Held-out steps not run before the merge\n\n')
    expect(boardOf(repo).runs.get('r1')!.digest!.text).toContain('- r1/01 step 01.2 — pass 1')
    const heldout = boardEvents(repo)
      .filter((e) => e.type === 'ticket.heldout')
      .map((e) => e.payload as { green: boolean; binderErrors: string[]; followUps?: string[] })
    expect(heldout.at(-1)!.binderErrors).toEqual(['01.2 an item is kept: the item is gone after a restart'])
    expect([...boardOf(repo).tickets.values()].filter((t) => t.followUpOf)).toEqual([])
    // The binder's patch never reached the main line.
    expect(git(repo, 'show', 'main:done.txt')).toBe('one')
  })
})

describe('werk run: the tier and G2 (#werk-loop-tier, #val-heldout-g2)', () => {
  test('every run records the feature tier first, stops at G2, and only a person passes it', async () => {
    const { repo } = setupRun()
    const fake = judged([{ match: 'Ticket: First', files: { 'done.txt': 'one\n' } }])
    const r = await runCli(repo, fake, ['run', 'r1', ...FAST])
    expect(r.code).toBe(0)
    expect(JSON.parse(r.stdout)).toMatchObject({ end: 'gate', detail: 'G2 waits for a person: werk gate r1 approve --actor you' })
    const ev = boardEvents(repo)
    const tier = ev.findIndex((e) => e.type === 'run.tier')
    expect(ev[tier].payload).toEqual({ run: 'r1', tier: 'feature' })
    expect(tier).toBeLessThan(ev.findIndex((e) => e.type === 'ticket.build.started'))
    // #pipe-builder-running-loop: the start names the loop's process, which the board only checks
    // for life; a ticket's stop never kills it.
    expect(typeof (ev.find((e) => e.type === 'ticket.build.started')!.payload as { pid?: number }).pid).toBe('number')
    const tip = git(repo, 'rev-parse', 'main')
    expect(ev.at(-2)).toMatchObject({ type: 'gate.waiting', payload: { run: 'r1', gate: 'G2', tip } })
    // The run lets go of the run last, so the board's trigger starts a new one.
    expect(ev.at(-1)).toMatchObject({ type: 'run.ended', payload: { run: 'r1', end: 'gate' } })

    // A second run on the same tree: its start ends the wait of the first, and its end opens the
    // gate again for the same tree, so the gate waits once (#ui-board-plan).
    const again = await runCli(repo, fake, ['run', 'r1', ...FAST])
    expect(JSON.parse(again.stdout).end).toBe('gate')
    const waits = boardEvents(repo).filter((e) => e.type === 'gate.waiting')
    expect(waits.map((e) => (e.payload as BoardEventMap['gate.waiting']).tip)).toEqual([tip, tip])
    expect(boardOf(repo).runs.get('r1')!.gates.G2).toMatchObject({ waiting: tip })
    expect(boardOf(repo).runs.get('r1')!.gates.G2?.passed).toBeUndefined()
    expect(boardEvents(repo).filter((e) => e.type === 'run.tier')).toHaveLength(2)

    const agent = await runCli(repo, fake, ['gate', 'r1', 'approve'])
    expect(agent.code).toBe(1)
    expect(agent.stderr).toContain('needs --actor you')
    const person = await runCli(repo, fake, ['gate', 'r1', 'approve', '--actor', 'you'])
    expect(person.code).toBe(0)
    expect(boardEvents(repo).at(-1)).toMatchObject({ type: 'gate.passed', actor: 'you', payload: { run: 'r1', gate: 'G2', tip } })
    expect(boardOf(repo).runs.get('r1')).toMatchObject({
      tier: 'feature',
      gates: { G2: { waiting: tip, passed: tip, reason: expect.any(String) } },
    })
    const after = await runCli(repo, fake, ['run', 'r1', ...FAST])
    expect(JSON.parse(after.stdout).end).toBe('done')
  })

  test('G2 opens again for a new tip after a later merge', async () => {
    const { repo } = setupRun()
    const fake = judged([
      { match: 'Ticket: First', files: { 'done.txt': 'one\n' } },
      { match: 'Ticket: Later', files: { 'later.txt': 'later\n' } },
    ])
    await runCli(repo, fake, ['run', 'r1', ...FAST])
    const tip1 = git(repo, 'rev-parse', 'main')
    expect((await runCli(repo, fake, ['gate', 'r1', 'approve', '--actor', 'you'])).code).toBe(0)

    // A ticket planned later merges, and the main line moves past the tip a person passed.
    planTicket(repo, { num: '02', text: ticket({ title: 'Later', cites: 'kid', stories: '2' }) })
    const r = await runCli(repo, fake, ['run', 'r1', ...FAST])
    expect(JSON.parse(r.stdout)).toMatchObject({ end: 'gate', detail: 'G2 waits for a person: werk gate r1 approve --actor you' })
    const tip2 = git(repo, 'rev-parse', 'main')
    expect(tip2).not.toBe(tip1)
    const waits = boardEvents(repo)
      .filter((e) => e.type === 'gate.waiting')
      .map((e) => (e.payload as { tip: string }).tip)
    expect(waits).toEqual([tip1, tip2])
    expect(boardOf(repo).runs.get('r1')!.gates.G2).toMatchObject({ waiting: tip2, passed: tip1 })

    expect((await runCli(repo, fake, ['gate', 'r1', 'approve', '--actor', 'you'])).code).toBe(0)
    expect(JSON.parse((await runCli(repo, fake, ['run', 'r1', ...FAST])).stdout).end).toBe('done')
  })

  test('a pass is for the tree G2 waits on, even when the main line has moved on (#val-heldout-g2)', async () => {
    const { repo } = setupRun()
    const fake = judged([{ match: 'Ticket: First', files: { 'done.txt': 'one\n' } }])
    await runCli(repo, fake, ['run', 'r1', ...FAST])
    const waiting = git(repo, 'rev-parse', 'main')

    // Another run merges: the main line moves past the tree this gate waits on.
    git(repo, 'commit', '--allow-empty', '-m', 'another run merges')
    expect(git(repo, 'rev-parse', 'main')).not.toBe(waiting)

    const person = await runCli(repo, fake, ['gate', 'r1', 'approve', '--actor', 'you'])
    expect(person.code).toBe(0)
    expect(boardOf(repo).runs.get('r1')!.gates.G2).toMatchObject({ waiting, passed: waiting })
  })

  test('G2 opens on the digest while a held-out step is not green, and the digest shows the step (#build-run-digest)', async () => {
    const { repo } = setupRun()
    const fake = judged([
      { match: 'You are the step author', result: 'Given a\nWhen b\nThen c' },
      { match: 'You are the binder', result: '[{"id": "01.1", "result": "binder-error", "detail": "no such screen"}]' },
      { match: 'Ticket: First', files: { 'done.txt': 'one\n' } },
    ])
    const r = await runCli(repo, fake, ['run', 'r1', ...FAST])
    expect(JSON.parse(r.stdout).end).toBe('gate')
    expect(boardEvents(repo).some((e) => e.type === 'gate.waiting')).toBe(true)
    expect(boardOf(repo).runs.get('r1')!.digest!.text).toContain('not run: 01.1')
  })

  test("an agent's decision stays off the map until the review places it, and the digest lists what became of it (#build-agent-decisions)", async () => {
    const { repo, first } = setupRun()
    const fake = judged([
      { match: 'Ticket: First', files: { 'done.txt': 'one\n' }, sh: [decision(first)] },
      { role: 'card-reviewer', sh: place(first, 'list-in-one-file'), result: placed('list-in-one-file') },
    ])
    const r = await runCli(repo, fake, ['run', 'r1', ...FAST])
    expect(JSON.parse(r.stdout).end).toBe('gate')
    const d = boardOf(repo).tickets.get(first)!.decisions
    expect(d).toEqual([expect.objectContaining({ decision: 'd1', by: 'builder', chosen: 'One file', card: 'list-in-one-file' })])
    const g = fold(readJsonl(join(repo, '.werk', 'log.jsonl')))
    expect(g.nodes.get('list-in-one-file')).toMatchObject({ proposed: true, status: 'decided', who: 'you' })
    // The review's card is the only one: no program proposed a card of its own before it.
    expect([...g.nodes.values()].filter((n) => n.proposed).map((n) => n.id)).toEqual(['list-in-one-file'])
    expect(boardOf(repo).runs.get('r1')!.digest!.text).toContain(
      `${first} d1: The list lives in one file per project. (the builder answered: Where does the list live?) — proposed as #list-in-one-file`,
    )
  })
})

describe('werk run: the decision review before G2 (#build-run-review)', () => {
  test('one session reads every open decision, starts with the tools of a proposer and its time limit, and G2 opens on its result; the same run is not reviewed twice', async () => {
    const { repo, first } = setupRun()
    const fake = judged([
      { match: 'Ticket: First', files: { 'done.txt': 'one\n' }, sh: [decision(first)] },
      {
        role: 'card-reviewer',
        sh: [...place(first, 'list-in-one-file'), 'echo "$CLAUDE_CODE_DISABLE_BACKGROUND_TASKS" > background.txt'],
        result: placed('list-in-one-file'),
      },
    ])
    const r = await runCli(repo, fake, ['run', 'r1', ...FAST])
    expect(JSON.parse(r.stdout).end).toBe('gate')

    // One launch, in the card reviewer's own role. The decision is in the file it reads.
    const [call, ...more] = reviewerCalls(fake)
    expect(more).toEqual([])
    expect(call!.prompt).toContain('1 decision(s) have no card. 0 proposed card(s) wait already.')
    expect(call!.prompt).toContain('Time limit: 120 minute(s).')
    const dir = join(realpathSync(repo), '.werk', 'runs', 'r1-review')
    expect(call!.prompt).toContain(join(dir, 'decisions.md'))
    expect(readFileSync(join(dir, 'decisions.md'), 'utf8')).toContain(`#### ${first}:d1 — The list lives in one file per project`)
    expect(readFileSync(join(dir, 'brief.md'), 'utf8')).toBe(call!.prompt)
    expect(readFileSync(join(dir, 'rules.md'), 'utf8')).toContain('Make a card easy to read cold')
    // It may start subagents, record, and propose. It has no accept and no remove.
    const tools = call!.argv.slice(call!.argv.indexOf('--allowedTools') + 1)
    for (const t of ['Agent', 'Bash(werk card-decision:*)', 'Bash(werk discard:*)']) expect(tools).toContain(t)
    expect(tools.join(' ')).not.toMatch(/accept|remove|restore/)
    expect(call!.argv[call!.argv.indexOf('--tools') + 1]).toContain('Agent')
    expect(call!.argv).toContain('--restricted')
    expect(call!.argv).toContain('--append-system-prompt')
    expect(readFileSync(join(repo, 'background.txt'), 'utf8').trim()).toBe('1')

    const log = readJsonl(join(repo, '.werk', 'log.jsonl'))
    expect(fold(log).ghostEdges).toContainEqual({ from: 'list-in-one-file', to: 'kid', type: 'refines' })
    expect(log.some((e) => e.type === 'change.accepted')).toBe(false)

    // Order: the review wrote its card before the digest, and the digest names it with the groups
    // it reported; G2 opened after the digest.
    const board = boardEvents(repo)
    const digestAt = board.findIndex((e) => e.type === 'run.digest')
    expect(digestAt).toBeGreaterThan(-1)
    expect(board.findIndex((e) => e.type === 'gate.waiting')).toBeGreaterThan(digestAt)
    const text = boardOf(repo).runs.get('r1')!.digest!.text
    expect(text).toContain('## Proposed cards, reviewed')
    expect(text).toContain('### Where data lives')
    expect(text).toContain('- #list-in-one-file — The list lives in one file per project.')
    expect(text).not.toContain('## Decisions with no card and no reason')
    expect(text).not.toContain('no tool to start a subagent')
    expect(text.indexOf('## Proposed cards, reviewed')).toBeLessThan(text.indexOf('## Decisions the agents made'))
    const pipeline = readJsonl<PipelineEvent>(join(repo, '.werk', 'pipeline.jsonl'))
    const ended = pipeline.find((e) => e.type === 'step.ended' && (e.payload as BuildStepEnded).name === 'card-reviewer')!
      .payload as BuildStepEnded
    expect(ended).toMatchObject({ step: 'session', result: 'ok', ticket: 'r1', costUsd: 0.01 })
    expect(readFileSync(join(repo, ended.file!), 'utf8')).toContain('"type":"result"')

    // A second end of the same run reads what the review left, and starts no second review.
    const again = await runCli(repo, fake, ['run', 'r1', ...FAST])
    expect(JSON.parse(again.stdout).end).toBe('gate')
    expect(reviewerCalls(fake)).toHaveLength(1)
    expect(boardOf(repo).runs.get('r1')!.digest!.text).toContain('- #list-in-one-file — The list lives in one file per project.')

    // A later plan of the same subtree is another run: the saved result does not describe its
    // cards, so its digest does not list them. The person accepted the card, so none waits.
    expect((await runCli(repo, fake, ['accept', 'list-in-one-file', '--actor', 'you'])).code).toBe(0)
    const last = boardEvents(repo).at(-1)!
    appendFileSync(
      join(repo, '.werk', 'board.jsonl'),
      `${JSON.stringify({ seq: last.seq + 1, at: new Date(Date.parse(last.at) + 1000).toISOString(), actor: 'agent', type: 'plan.started', payload: { run: 'r1' } })}\n`,
    )
    const later = await runCli(repo, fake, ['run', 'r1', ...FAST])
    expect(JSON.parse(later.stdout).end).toBe('gate')
    expect(reviewerCalls(fake)).toHaveLength(1)
    expect(boardOf(repo).runs.get('r1')!.digest!.text).not.toContain('## Proposed cards')
  })

  test('a decision can need no card: the digest gives the reason, and says that no card waits', async () => {
    const { repo, first } = setupRun()
    const fake = judged([
      { match: 'Ticket: First', files: { 'done.txt': 'one\n' }, sh: [decision(first)] },
      {
        role: 'card-reviewer',
        sh: [`werk card-decision ${first}:d1 --no-card "A fact of the code."`],
        // A session whose tool list holds no Agent says so in the digest.
        events: [{ type: 'system', subtype: 'init', tools: ['Read', 'Bash'] }],
        result: '{"groups": [], "notes": []}',
      },
    ])
    await runCli(repo, fake, ['run', 'r1', ...FAST])
    const text = boardOf(repo).runs.get('r1')!.digest!.text
    expect(text).toContain('No card waits for you from this run.')
    expect(text).toContain('no tool to start a subagent')
    expect(text).toContain('(the builder answered: Where does the list live?) — no card: A fact of the code.')
    expect(fold(readJsonl(join(repo, '.werk', 'log.jsonl'))).nodes.size).toBe(2)
  })

  test('an accept in the log during the review drops its result, and G2 still opens on a digest that says the review did not run', async () => {
    const { repo, first } = setupRun()
    const fake = judged([
      { match: 'Ticket: First', files: { 'done.txt': 'one\n' }, sh: [decision(first)] },
      // The review breaks its rule from the shell, with the claim only a person may make. The
      // command runs in the review's session, so the accept in the log carries the session tag.
      {
        role: 'card-reviewer',
        sh: [...place(first, 'list-in-one-file'), 'werk accept list-in-one-file --actor you'],
        result: placed('list-in-one-file'),
      },
    ])
    const r = await runCli(repo, fake, ['run', 'r1', ...FAST])
    expect(JSON.parse(r.stdout).end).toBe('gate')
    const accepts = readJsonl(join(repo, '.werk', 'log.jsonl')).filter((e) => e.type === 'change.accepted')
    expect(accepts.length).toBeGreaterThan(0)
    for (const e of accepts) expect(e).toMatchObject({ actor: 'you', session: expect.stringMatching(/^card-review:r1:/) })
    const text = boardOf(repo).runs.get('r1')!.digest!.text
    expect(text).toContain('## Proposed cards, not reviewed')
    expect(text).toContain('the log shows an accept of #list-in-one-file')
    expect(text).not.toContain('### Where data lives')
    expect(boardEvents(repo).some((e) => e.type === 'gate.waiting')).toBe(true)
    expect(readFileSync(join(repo, '.werk', 'runs', 'r1-digest.md'), 'utf8')).toContain('not reviewed')
  })

  test("a person's accept in the log during the review, with no session tag, keeps its result", async () => {
    const { repo, first } = setupRun()
    const fake = judged([
      { match: 'Ticket: First', files: { 'done.txt': 'one\n' }, sh: [decision(first)] },
      // A person clicks the check mark in the map while the review runs: a command with no session tag.
      {
        role: 'card-reviewer',
        sh: [...place(first, 'list-in-one-file'), 'env -u WERK_SESSION werk accept list-in-one-file --actor you'],
        result: placed('list-in-one-file'),
      },
    ])
    const r = await runCli(repo, fake, ['run', 'r1', ...FAST])
    expect(JSON.parse(r.stdout).end).toBe('gate')
    const log = readJsonl(join(repo, '.werk', 'log.jsonl'))
    const accepts = log.filter((e) => e.type === 'change.accepted')
    expect(accepts.length).toBeGreaterThan(0)
    expect(accepts.every((e) => e.session === undefined)).toBe(true)
    const text = boardOf(repo).runs.get('r1')!.digest!.text
    expect(text).toContain('## Proposed cards, reviewed')
    expect(text).toContain('### Where data lives')
    expect(text).not.toContain('the log shows an accept')
  })

  test('a review that runs the accept verb is ended at the first call, and its answer is not read', async () => {
    const { repo, first } = setupRun()
    const call = {
      type: 'assistant',
      message: {
        role: 'assistant',
        content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'werk accept list-in-one-file --actor you' } }],
      },
    }
    const fake = judged([
      { match: 'Ticket: First', files: { 'done.txt': 'one\n' }, sh: [decision(first)] },
      { role: 'card-reviewer', sh: place(first, 'list-in-one-file'), events: [call], hangMs: 20_000, result: placed('list-in-one-file') },
    ])
    const r = await runCli(repo, fake, ['run', 'r1', ...FAST])
    expect(JSON.parse(r.stdout).end).toBe('gate')
    const text = boardOf(repo).runs.get('r1')!.digest!.text
    expect(text).toContain('the review ran the accept verb (werk accept list-in-one-file --actor you), and only a person accepts')
    expect(text).not.toContain('### Where data lives')
    // The session ended long before the fake's own pause of 20 seconds.
    const pipeline = readJsonl<PipelineEvent>(join(repo, '.werk', 'pipeline.jsonl'))
    const ended = pipeline.find((e) => e.type === 'step.ended' && (e.payload as BuildStepEnded).name === 'card-reviewer')!
      .payload as BuildStepEnded
    expect(ended).toMatchObject({ result: 'stopped' })
    expect(ended.ms).toBeLessThan(15_000)
    expect(fold(readJsonl(join(repo, '.werk', 'log.jsonl'))).nodes.get('list-in-one-file')).toMatchObject({ proposed: true })
  })

  test('a review that ends early keeps what it recorded, and the next end of the run reviews the rest', async () => {
    const { repo, first } = setupRun()
    const fake = judged([
      { match: 'Ticket: First', files: { 'done.txt': 'one\n' }, sh: [decision(first), decision(first)] },
      { role: 'card-reviewer', times: 1, sh: place(first, 'list-in-one-file'), exitCode: 1 },
      {
        role: 'card-reviewer',
        sh: [`werk card-decision ${first}:d2 --card list-in-one-file`],
        result: placed('list-in-one-file'),
      },
    ])
    const r = await runCli(repo, fake, ['run', 'r1', ...FAST])
    expect(JSON.parse(r.stdout).end).toBe('gate')
    const text = boardOf(repo).runs.get('r1')!.digest!.text
    expect(text).toContain('The review did not run to an end: its session ended:')
    expect(text).toContain(`1 decision(s) have no card and no reason. The next end of the run reviews them: ${first}:d2.`)
    expect(text).toContain('— proposed as #list-in-one-file')

    await runCli(repo, fake, ['run', 'r1', ...FAST, '--review-timeout', '600'])
    const [, second] = reviewerCalls(fake)
    expect(second!.prompt).toContain('Time limit: 10 minute(s).')
    // The card of the failed review is read again, beside the decision that still waits.
    expect(second!.prompt).toContain('1 decision(s) have no card. 1 proposed card(s) wait already.')
    const after = boardOf(repo).runs.get('r1')!.digest!.text
    expect(after).toContain('## Proposed cards, reviewed')
    expect(after).not.toContain('## Decisions with no card and no reason')
  })

  test('a review that fails does not block G2: the digest says it did not run, and no card is in the map', async () => {
    const { repo, first } = setupRun()
    const fake = judged([
      { match: 'Ticket: First', files: { 'done.txt': 'one\n' }, sh: [decision(first)] },
      { role: 'card-reviewer', exitCode: 1, stderr: 'the model is overloaded', result: 'overloaded' },
    ])
    const r = await runCli(repo, fake, ['run', 'r1', ...FAST])
    expect(r.code).toBe(0)
    expect(JSON.parse(r.stdout).end).toBe('gate')
    expect(boardEvents(repo).some((e) => e.type === 'gate.waiting')).toBe(true)
    const text = boardOf(repo).runs.get('r1')!.digest!.text
    expect(text).toContain('## Proposed cards, not reviewed')
    expect(text).toContain('The review did not run to an end: its session ended:')
    expect(text).toContain(`The next end of the run reviews them: ${first}:d1.`)
    expect(boardOf(repo).tickets.get(first)!.decisions[0]!.card).toBeUndefined()
    expect(fold(readJsonl(join(repo, '.werk', 'log.jsonl'))).nodes.size).toBe(2)
    // A later end of the run tries the review again: a failed review leaves nothing saved.
    await runCli(repo, fake, ['run', 'r1', ...FAST])
    expect(reviewerCalls(fake)).toHaveLength(2)
  })

  test('a card that the review records and then discards holds no decision', async () => {
    const { repo, first } = setupRun()
    const fake = judged([
      { match: 'Ticket: First', files: { 'done.txt': 'one\n' }, sh: [decision(first)] },
      {
        role: 'card-reviewer',
        sh: [...place(first, 'list-in-one-file'), 'werk discard list-in-one-file'],
        result: '{"groups": [], "notes": []}',
      },
    ])
    await runCli(repo, fake, ['run', 'r1', ...FAST])
    expect(boardOf(repo).tickets.get(first)!.decisions[0]!.card).toBeUndefined()
    expect(boardOf(repo).runs.get('r1')!.digest!.text).toContain(`The next end of the run reviews them: ${first}:d1.`)
  })

  test('an answer with no list of groups is a review that did not run to an end', async () => {
    const { repo, first } = setupRun()
    const fake = judged([
      { match: 'Ticket: First', files: { 'done.txt': 'one\n' }, sh: [decision(first)] },
      { role: 'card-reviewer', result: 'I read the cards. They are fine.' },
    ])
    await runCli(repo, fake, ['run', 'r1', ...FAST])
    expect(boardOf(repo).runs.get('r1')!.digest!.text).toContain('The review did not run to an end: its answer holds no list of groups.')
  })

  test('a run with no decision and no proposed card starts no review', async () => {
    const { repo } = setupRun()
    const fake = judged([{ match: 'Ticket: First', files: { 'done.txt': 'one\n' } }])
    const r = await runCli(repo, fake, ['run', 'r1', ...FAST])
    expect(JSON.parse(r.stdout).end).toBe('gate')
    expect(reviewerCalls(fake)).toEqual([])
    expect(boardOf(repo).runs.get('r1')!.digest!.text).not.toContain('Proposed cards')
  })
})

describe('werk run returns once the loop has started (#agents-cli-run)', () => {
  /** The builder goes silent for a minute, so the detached loop is still building when a test looks. */
  const SLOW = ['--timeout', '120', '--silence', '120', '--check-timeout', '20']
  const isAlive = (pid: number) => {
    try {
      process.kill(pid, 0)
      return true
    } catch {
      return false
    }
  }
  const until = async (ok: () => boolean, ms = 15_000) => {
    const end = Date.now() + ms
    while (!ok() && Date.now() < end) await new Promise((r) => setTimeout(r, 100))
    return ok()
  }

  test('without a flag it returns at once and leaves a detached loop; --stop stops that loop', async () => {
    const { repo, first } = setupRun()
    const fake = judged([{ match: 'Ticket: First', hangMs: 60_000, result: 'done' }])
    const started = Date.now()
    const r = await runCli(repo, fake, ['run', 'r1', ...SLOW])
    let pid: number | undefined
    try {
      expect(r.code).toBe(0)
      const out = JSON.parse(r.stdout) as { run: string; pid: number; log: string }
      pid = out.pid
      expect(out.run).toBe('r1')
      expect(out.log).toBe(join(repo, '.werk', 'runs', 'run-r1.log'))
      expect(Date.now() - started).toBeLessThan(30_000)
      // The loop outlives the command, and it holds the run.
      expect(isAlive(pid)).toBe(true)
      expect(boardOf(repo).runs.get('r1')?.pid).toBe(pid)
      expect(await until(() => boardOf(repo).tickets.get(first)?.column === 'building')).toBe(true)

      const s = await runCli(repo, fake, ['run', 'r1', '--stop'])
      expect(s.code).toBe(0)
      expect(JSON.parse(s.stdout)).toEqual({ run: 'r1', pid, stopped: true })
      expect(isAlive(pid)).toBe(false)
      // The stop moved the ticket back to ready (#build-column-live), and the loop's own
      // output is in its log.
      expect(boardOf(repo).tickets.get(first)).toMatchObject({ column: 'ready' })
      // #prin-log: the end says who stopped the run, and each line of its log has a time.
      const ended = { run: 'r1', end: 'stopped', detail: 'stopped by an agent, with SIGTERM' }
      expect(boardEvents(repo).findLast((e) => e.type === 'run.ended')).toMatchObject({ payload: ended })
      expect(readFileSync(out.log, 'utf8')).toContain('"end": "stopped"')
      expect(readFileSync(out.log, 'utf8')).toMatch(/^\d{4}-\d\d-\d\dT[\d:.]+Z running r1 /m)
    } finally {
      if (pid !== undefined && isAlive(pid)) process.kill(-pid, 'SIGKILL')
    }
  })

  test('--stop with no run in progress fails and stops nothing', async () => {
    const { repo } = setupRun()
    const r = await runCli(repo, fakeClaude([]), ['run', 'r1', '--stop'])
    expect(r.code).toBe(1)
    expect(r.stderr).toContain('no run of r1 is in progress. Nothing stopped.')
    expect(boardEvents(repo).some((e) => e.type === 'run.started' || e.type === 'build.ended')).toBe(false)
  })

  test('a loop that ends before it holds the run prints its output and passes on its exit code', async () => {
    const { repo } = setupRun()
    const r = await runCli(repo, fakeClaude([]), ['run', 'nope', ...SLOW])
    expect(r.code).toBe(1)
    expect(r.stderr).toContain('"end": "error"')
  })
})

describe('werk run: affected tests before a merge, every test on the main line after it (#pipe-affected-tests, #build-full-suite-main)', () => {
  /** `make test` writes down the change base it got. With none, every test runs, and one of
   *  them, which no change set picks, is red on a tree that holds the ticket but not the fix. */
  const missed = `test:\n\t@echo "check [$$WERK_CHANGED_SINCE]" >> "$(REC)"\n\t@test -f done.txt || exit 1\n\t@test -n "$$WERK_CHANGED_SINCE" || test -f fix.txt || (echo "the missed test is red" && exit 1)\ntypecheck:\n\t@true\nlint:\n\t@true\n`

  test('a test that the pick missed is red on the main line, and a ticket that runs every test repairs it', async () => {
    const rec = join(mkdtempSync(join(tmpdir(), 'werk-rec-')), 'seen')
    const { repo, first } = setupRun()
    writeFileSync(join(repo, 'Makefile'), missed)
    git(repo, 'commit', '-q', '-am', 'the checks')
    const tip = git(repo, 'rev-parse', 'main')
    const fake = judged([
      { match: 'Ticket: Fix the red checks', files: { 'fix.txt': 'fixed\n' }, sh: ['echo "builder [$WERK_CHANGED_SINCE]" >> "$REC"'] },
      { match: 'Ticket: First', files: { 'done.txt': 'one\n' }, sh: ['echo "builder [$WERK_CHANGED_SINCE]" >> "$REC"'] },
    ])
    const r = await runCli(repo, fake, ['run', 'r1', ...FAST], { REC: rec })
    expect(r.code).toBe(0)
    const out = JSON.parse(r.stdout)
    expect(out.merges.map((m: { green: boolean }) => m.green)).toEqual([true, true])

    const full = boardEvents(repo)
      .filter((e) => e.type === 'run.full-suite')
      .map((e) => e.payload as BoardEventMap['run.full-suite'])
    expect(full.map((p) => [p.ticket, p.commit, p.failed, p.followUp])).toEqual([
      [first, out.merges[0].commit, ['make test'], 'r1/02'],
      ['r1/02', out.merges[1].commit, [], undefined],
    ])
    expect(boardOf(repo).tickets.get('r1/02')).toMatchObject({ column: 'done', redMain: true })
    // #build-check-time-hard: the full run records each check's time, for the next builders.
    expect(full.at(-1)!.checks).toEqual([{ cmd: 'make test', ms: expect.any(Number), ok: true, file: expect.any(String) }])
    const builder = fake.calls().findLast((c) => c.role === 'builder')!
    expect(builder.prompt).toContain('## Time limits')
    expect(builder.prompt).toContain('is killed after 20 s.')

    const seen = readFileSync(rec, 'utf8').trim().split('\n')
    expect(seen).toEqual([
      // The first ticket: its builder, its pass and its merge get the tip it builds on.
      `builder [${tip}]`,
      `check [${tip}]`,
      `check [${tip}]`,
      // Every test on the merged line, red, and once more.
      'check []',
      'check []',
      // The ticket for the red main line: no change set anywhere, and the full run after it.
      'builder []',
      'check []',
      'check []',
      'check []',
    ])
  })
})

describe('werk run: the run monitor repairs a slow check (#build-run-monitor)', () => {
  test('a check over 40% of its limit gets a judged ticket that builds and merges, with no step author, and the session holds no build', async () => {
    const { repo, first } = setupRun()
    // Five green full runs of this run, each 10 s of the 20 s limit.
    const seeded = [1, 2, 3, 4, 5].map((n) =>
      JSON.stringify({
        seq: 1000 + n,
        at: new Date().toISOString(),
        actor: 'agent',
        type: 'run.full-suite',
        payload: { run: 'r1', ticket: first, commit: `old${n}`, ms: 1, failed: [], checks: [{ cmd: 'make test', ms: 10_000, ok: true }] },
      }),
    )
    appendFileSync(join(repo, '.werk', 'board.jsonl'), `${seeded.join('\n')}\n`)
    const verdict = {
      file: true,
      why: 'the wait is in the tests',
      title: 'Wait for a signal in the slow tests',
      cause: 'Two tests wait a fixed time.',
      changes: ['Wait for the signal.'],
      evidence: ['sum.test.ts: 6 s - a fixed wait'],
    }
    const fake = judged([
      { role: 'monitor-judge', result: JSON.stringify(verdict) },
      { match: 'Ticket: Wait for a signal in the slow tests', files: { 'fast.txt': 'fast\n', 'done.txt': 'one\n' } },
      { match: 'Ticket: First', files: { 'done.txt': 'one\n' } },
    ])
    const r = await runCli(repo, fake, ['run', 'r1', ...FAST])
    expect(r.code).toBe(0)
    const out = JSON.parse(r.stdout)
    expect(out).toMatchObject({ end: 'gate' })

    const slow = boardOf(repo).tickets.get('r1/02')!
    expect(slow).toMatchObject({ column: 'done', monitor: 'slow-check:make test' })
    expect(slow.followUpOf).toBeUndefined()
    // The ticket of the plan starts while the agent still judges; the monitor's ticket follows.
    expect(r.stderr.indexOf(`building ${first}`)).toBeGreaterThan(-1)
    expect(r.stderr.indexOf(`building ${first}`)).toBeLessThan(r.stderr.indexOf('it filed r1/02'))
    expect(r.stderr.indexOf('building r1/02')).toBeGreaterThan(r.stderr.indexOf('it filed r1/02'))
    // No held-out step is written for it.
    expect(boardEvents(repo).filter((e) => e.type === 'ticket.steps' && (e.payload as { id: string }).id === 'r1/02')).toEqual([])
    expect(boardOf(repo).runs.get('r1')!.digest!.text).toContain(
      '- filed r1/02 for `slow-check:make test`: Wait for a signal in the slow tests',
    )
  })
})

describe('werk run: a test that passes only on a rerun gets the flaky-test ticket (#build-flaky-ticket)', () => {
  test('the ticket is filed once the test is on the main line, builds and merges, with no step author', async () => {
    const flag = join(mkdtempSync(join(tmpdir(), 'werk-flaky-')), 'ran')
    const { repo, first } = setupRun()
    // `make test` is red the first time it sees the ticket's work, and green ever after.
    writeFileSync(
      join(repo, 'Makefile'),
      `test:\n\t@test -f done.txt || exit 1\n\t@test -f "$(FLAG)" || { touch "$(FLAG)"; echo "(fail) sum > adds the sum [1ms]"; exit 1; }\ntypecheck:\n\t@true\nlint:\n\t@true\n`,
    )
    git(repo, 'commit', '-q', '-am', 'the checks')
    const fake = judged([
      { match: 'Ticket: Make the flaky tests', files: { 'steady.txt': 'steady\n' } },
      { match: 'Ticket: First', files: { 'done.txt': 'one\n' } },
    ])
    const r = await runCli(repo, fake, ['run', 'r1', ...FAST], { FLAG: flag, WERK_LOAD_WAIT_MS: '0' })
    expect(r.code).toBe(0)
    expect(JSON.parse(r.stdout)).toMatchObject({ end: 'gate' })

    const t = boardOf(repo).tickets.get('r1/02')!
    expect(t).toMatchObject({ column: 'done', monitor: 'flaky-tests', followUpOf: first })
    expect(readFileSync(join(repo, '.werk', 'tickets', 'r1', '02.md'), 'utf8')).toContain('sum > adds the sum')
    expect(boardEvents(repo).filter((e) => e.type === 'ticket.steps' && (e.payload as { id: string }).id === 'r1/02')).toEqual([])
    expect(boardOf(repo).runs.get('r1')!.digest!.text).toContain('- filed r1/02 for `flaky-tests`')
  })
})
