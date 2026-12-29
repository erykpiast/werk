import { describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { appendBoard, foldBoard, readBoard } from './board.ts'
import { fold } from './fold.ts'
import { fakeClaude, git, makeRepo, readJsonl, runCli, writeLog } from './testing/fixture.ts'
import type { FakeRule } from './testing/fake-claude.ts'
import { SPEC, ticket } from './testing/samples.ts'
import { parseTicket } from './ticket.ts'

const DECISION = JSON.stringify([
  { id: 'root-store', title: 'Items are kept in one JSON file', why: 'No card says where.', body: 'One file.' },
])
const DIR = '.werk/tickets/root'
const SPEC_RULE: FakeRule = {
  match: 'You are the spec writer',
  files: { '.werk/specs/root.md': SPEC, '.werk/specs/root.decisions.json': DECISION },
}
const REVIEW_OK: FakeRule = { role: 'ticket-reviewer', result: '[]' }

/** The outline that a set of ticket files implies, as the outline writer writes it. */
function outlineOf(tickets: Record<string, string>): string {
  return JSON.stringify(
    Object.entries(tickets).flatMap(([n, text]) => {
      const t = parseTicket(`${n}.md`, text)
      return t
        ? [
            {
              num: Number(n),
              title: t.title,
              cites: t.cites,
              blocked_by: t.blockedBy,
              stories: t.stories,
              touches: t.touches,
              delivers: t.whatToBuild,
            },
          ]
        : []
    }),
  )
}

const outlineRule = (tickets: Record<string, string>, more: Partial<FakeRule> = {}): FakeRule => ({
  role: 'outline-writer',
  files: { [`${DIR}/outline.json`]: outlineOf(tickets), '.werk/specs/root.ticket-decisions.json': '[]' },
  ...more,
})
const bodyRule = (tickets: Record<string, string>, more: Partial<FakeRule> = {}): FakeRule => ({
  role: 'body-writer',
  files: Object.fromEntries(Object.entries(tickets).map(([n, t]) => [`${DIR}/${n}.md`, t])),
  ...more,
})

/** The spec writer, an outline of `tickets`, one body writer that writes them, and a reviewer
 *  that finds no conflict. */
function plannerRules(tickets: Record<string, string>): FakeRule[] {
  return [SPEC_RULE, outlineRule(tickets), bodyRule(tickets), REVIEW_OK]
}

const nums = (n: number) => Array.from({ length: n }, (_, i) => String(i + 1).padStart(2, '0'))

describe('werk plan', () => {
  test('an outline whose chain of blocked_by is too deep goes back to a fresh outline writer with what is wrong, and the reshaped plan goes on the board (#plan-shape)', async () => {
    const repo = makeRepo()
    writeLog(repo, [{ id: 'root' }])
    // Seven tickets in one chain, then the same seven in two short chains.
    const deep = Object.fromEntries(
      nums(7).map((n, i) => [
        n,
        ticket({ title: `T${i + 1}`, cites: 'root', stories: i === 0 ? '1, 2' : '1', blocked: i ? nums(i)[i - 1] : '' }),
      ]),
    )
    const shallow = Object.fromEntries(
      nums(7).map((n, i) => [
        n,
        ticket({ title: `T${i + 1}`, cites: 'root', stories: i === 0 ? '1, 2' : '1', blocked: i > 0 && i < 4 ? nums(i)[i - 1] : '' }),
      ]),
    )
    const fake = fakeClaude([
      SPEC_RULE,
      outlineRule(shallow, { match: 'The outline must change' }),
      outlineRule(deep),
      bodyRule(shallow),
      REVIEW_OK,
    ])
    const r = await runCli(repo, fake, ['plan', 'root'])
    const out = JSON.parse(r.stdout)
    expect(out.ok).toBe(true)
    const rounds = fake.calls().filter((c) => c.prompt.includes('The outline must change'))
    expect(rounds).toHaveLength(1)
    expect(rounds[0].prompt).toContain('The longest chain of blocked_by holds 7 tickets (01 -> 02 -> 03 -> 04 -> 05 -> 06 -> 07)')
    // No body writer starts before the outline passes.
    expect(fake.calls().map((c) => c.role)).toEqual([
      'spec-writer',
      'outline-writer',
      'outline-writer',
      'body-writer',
      'body-writer',
      'ticket-reviewer',
    ])
    const planned = readJsonl(join(repo, '.werk', 'board.jsonl'))
      .filter((e) => e.type === 'ticket.planned')
      .map((e) => e.payload as { id: string; blockedBy: string[] })
    expect(planned.find((t) => t.id === 'root/05')!.blockedBy).toEqual([])
  })

  test('the outline writer is told every limit the program checks, so it need not look one up (#plan-tickets-outline)', async () => {
    const repo = makeRepo()
    writeLog(repo, [{ id: 'root' }])
    const fake = fakeClaude(plannerRules({ '01': ticket({ title: 'List', cites: 'root', stories: '1, 2' }) }))
    await runCli(repo, fake, ['plan', 'root'])
    const outline = fake.calls().find((c) => c.role === 'outline-writer')!
    expect(outline.prompt).toContain('The longest chain of blocked_by holds at most 6 tickets.')
    expect(outline.prompt).toContain('no ticket below a root holds back more than half of the others')
    expect(outline.prompt).toContain('never by a file path: no slash, no file extension')
  })

  test('bodies are written in batches at once, and each body writer reads the whole outline but only the cards its batch cites (#plan-tickets-body-input)', async () => {
    const repo = makeRepo()
    writeLog(repo, [
      { id: 'root', body: 'the root body' },
      { id: 'kid', parent: 'root', body: 'the kid body' },
    ])
    const tickets = Object.fromEntries(
      nums(7).map((n, i) => [n, ticket({ title: `T${i + 1}`, cites: i === 6 ? 'kid' : 'root', stories: i === 0 ? '1, 2' : '1' })]),
    )
    const late = { '07': tickets['07'] }
    const early = Object.fromEntries(nums(6).map((n) => [n, tickets[n]]))
    const fake = fakeClaude([SPEC_RULE, outlineRule(tickets), bodyRule(late, { match: 'tickets 07 only' }), bodyRule(early), REVIEW_OK])
    const r = await runCli(repo, fake, ['plan', 'root'])
    expect(JSON.parse(r.stdout).planned).toEqual(nums(7).map((n) => `root/${n}`))
    const bodies = fake.calls().filter((c) => c.role === 'body-writer')
    expect(bodies).toHaveLength(2)
    const first = bodies.find((c) => c.prompt.includes('tickets 01, 02, 03, 04, 05, 06 only'))!
    const second = bodies.find((c) => c.prompt.includes('tickets 07 only'))!
    for (const c of [first, second]) expect(c.prompt).toContain('- 07 T7 — delivers: T7, end to end.')
    expect(first.prompt).toContain('the root body')
    expect(first.prompt).not.toContain('the kid body')
    expect(second.prompt).toContain('the kid body')
    expect(second.prompt).not.toContain('the root body')
    // #build-overseer-silence-tool-stream: every session streams its tool calls' input.
    expect(fake.calls().map((c) => c.toolStream)).toEqual(fake.calls().map(() => '1'))
    // The cost panel counts every body writer as one stage.
    const sessions = readJsonl(join(repo, '.werk', 'pipeline.jsonl'))
      .filter((e) => e.type === 'step.ended' && e.payload.step === 'session')
      .map((e) => e.payload.name)
    expect(sessions.sort()).toEqual(['body-writer-1', 'body-writer-2', 'outline-writer', 'spec-writer', 'ticket-reviewer'])
  })

  test('a body that fails its own check goes once to a fresh body writer with what is wrong, under the outline header (#plan-tickets-outline)', async () => {
    const repo = makeRepo()
    writeLog(repo, [{ id: 'root' }])
    const good = {
      '01': ticket({ title: 'List', cites: 'root', stories: '1' }),
      '02': ticket({ title: 'Add', cites: 'root', stories: '2', blocked: '01' }),
    }
    const bad = { ...good, '02': ticket({ title: 'Something else', cites: 'other', stories: '2', checks: '- `bun test`' }) }
    const fake = fakeClaude([SPEC_RULE, outlineRule(good), bodyRule(good, { match: 'These bodies must change' }), bodyRule(bad), REVIEW_OK])
    const out = JSON.parse((await runCli(repo, fake, ['plan', 'root'])).stdout)
    const again = fake.calls().find((c) => c.prompt.includes('These bodies must change'))!
    expect(again.prompt).toContain('- 02: the make-targets check failed: not a make target')
    expect(out.planned).toEqual(['root/01', 'root/02'])
    // The header is the outline's, whatever a body writer put above its sections.
    expect(readFileSync(join(repo, DIR, '02.md'), 'utf8')).toStartWith('title: Add\ncites: root\nblocked_by: 01\n')
  })

  test('a body that still fails its own check after the second writer stops the plan with the ticket named, and nothing reaches the board (#plan-tickets-keep-passing)', async () => {
    const repo = makeRepo()
    writeLog(repo, [{ id: 'root' }])
    const good = {
      '01': ticket({ title: 'List', cites: 'root', stories: '1' }),
      '02': ticket({ title: 'Add', cites: 'root', stories: '2', blocked: '01' }),
    }
    const bad = { ...good, '02': ticket({ title: 'Add', cites: 'root', stories: '2', checks: '- `bun test`' }) }
    const fake = fakeClaude([SPEC_RULE, outlineRule(good), bodyRule(bad), REVIEW_OK])
    const r = await runCli(repo, fake, ['plan', 'root'])
    expect(`${r.stdout}${r.stderr}`).toContain('ticket 02 still fails after a second writer: the make-targets check failed')
    expect(fake.calls().filter((c) => c.role === 'body-writer')).toHaveLength(2)
    expect(fake.calls().some((c) => c.role === 'ticket-reviewer')).toBe(false)
    expect(readJsonl(join(repo, '.werk', 'board.jsonl')).some((e) => e.type === 'ticket.planned')).toBe(false)
  })

  test('a review rewrite that fails its own check gives way to the text it rewrote, and the plan says the conflict stays open (#plan-tickets-keep-passing)', async () => {
    const repo = makeRepo()
    writeLog(repo, [{ id: 'root' }])
    const tickets = {
      '01': ticket({ title: 'List', cites: 'root', stories: '1' }),
      '02': ticket({ title: 'Add', cites: 'root', stories: '2' }),
    }
    const broken = { '02': ticket({ title: 'Add', cites: 'root', stories: '2', checks: '- `bun test`' }) }
    const finding = JSON.stringify([{ tickets: [2, 1], finding: '01 lists by card id, 02 adds by title' }])
    const fake = fakeClaude([
      SPEC_RULE,
      outlineRule(tickets),
      bodyRule(broken, { match: 'These bodies must change' }),
      bodyRule(tickets),
      { role: 'ticket-reviewer', result: finding },
    ])
    const out = JSON.parse((await runCli(repo, fake, ['plan', 'root'])).stdout)
    expect(out.planned).toEqual(['root/01', 'root/02'])
    expect(readFileSync(join(repo, DIR, '02.md'), 'utf8')).not.toContain('bun test')
    // A reverted rewrite is already named as open: the reviewer does not read it again.
    expect(fake.calls().filter((c) => c.role === 'ticket-reviewer')).toHaveLength(1)
    const ended = readJsonl(join(repo, '.werk', 'board.jsonl')).find((e) => e.type === 'plan.ended')!
    expect((ended.payload as { detail?: string }).detail).toContain('ticket 02 keeps its earlier text')
    expect((ended.payload as { detail?: string }).detail).toContain('the conflict stays open: 01 lists by card id, 02 adds by title')
  })

  test('a reviewer finding sends the later ticket of a conflict to a fresh body writer with the finding (#plan-tickets-review)', async () => {
    const repo = makeRepo()
    writeLog(repo, [{ id: 'root' }])
    const tickets = {
      '01': ticket({ title: 'List', cites: 'root', stories: '1' }),
      '02': ticket({ title: 'Add', cites: 'root', stories: '2' }),
    }
    const fixed = { '02': ticket({ title: 'Add', cites: 'root', stories: '2' }).replace('Add, end to end.', 'Add by card id, end to end.') }
    const finding = JSON.stringify([{ tickets: [2, 1], finding: '01 lists by card id, 02 adds by title' }])
    const fake = fakeClaude([
      SPEC_RULE,
      outlineRule(tickets),
      bodyRule(fixed, { match: 'These bodies must change' }),
      bodyRule(tickets),
      { role: 'ticket-reviewer', result: finding },
    ])
    const out = JSON.parse((await runCli(repo, fake, ['plan', 'root'])).stdout)
    expect(out.planned).toEqual(['root/01', 'root/02'])
    const review = fake.calls().find((c) => c.role === 'ticket-reviewer')!
    expect(review.argv.slice(review.argv.indexOf('--allowedTools') + 1)).toEqual(['Read', 'Grep', 'Glob'])
    const again = fake.calls().find((c) => c.prompt.includes('These bodies must change'))!
    expect(again.prompt).toContain('tickets 02 only')
    expect(again.prompt).toContain('- 02: 01 lists by card id, 02 adds by title')
    expect(readFileSync(join(repo, DIR, '02.md'), 'utf8')).toContain('Add by card id, end to end.')
  })

  test('the reviewer reads each kept rewrite once more beside the tickets it conflicted with, and a conflict it still finds is named in the end detail, not rewritten again (#plan-tickets-review)', async () => {
    const repo = makeRepo()
    writeLog(repo, [{ id: 'root' }])
    const tickets = {
      '01': ticket({ title: 'List', cites: 'root', stories: '1' }),
      '02': ticket({ title: 'Add', cites: 'root', stories: '2' }),
    }
    const fixed = {
      '02': ticket({ title: 'Add', cites: 'root', stories: '2' }).replace('Add, end to end.', 'Add by card title, end to end.'),
    }
    const finding = JSON.stringify([{ tickets: [2, 1], finding: '01 lists by card id, 02 adds by title' }])
    const still = JSON.stringify([{ tickets: [1, 2], finding: '02 still adds by title' }])
    const fake = fakeClaude([
      SPEC_RULE,
      outlineRule(tickets),
      bodyRule(fixed, { match: 'These bodies must change' }),
      bodyRule(tickets),
      { role: 'ticket-reviewer', match: 'A first review found conflicts', result: still },
      { role: 'ticket-reviewer', result: finding },
    ])
    const out = JSON.parse((await runCli(repo, fake, ['plan', 'root'])).stdout)
    expect(out.planned).toEqual(['root/01', 'root/02'])
    const reviews = fake.calls().filter((c) => c.role === 'ticket-reviewer')
    expect(reviews).toHaveLength(2)
    const again = reviews[1]
    expect(again.argv.slice(again.argv.indexOf('--allowedTools') + 1)).toEqual(['Read', 'Grep', 'Glob'])
    expect(again.prompt).toContain('### 02, rewritten beside 01, to settle:\n\n- 01 lists by card id, 02 adds by title')
    expect(again.prompt).toContain('Add by card title, end to end.')
    expect(again.prompt).toContain('### 01.md')
    // One rewrite only: the second read rewrites nothing.
    expect(fake.calls().filter((c) => c.role === 'body-writer')).toHaveLength(2)
    expect(readFileSync(join(repo, DIR, '02.md'), 'utf8')).toContain('Add by card title, end to end.')
    const ended = readJsonl(join(repo, '.werk', 'board.jsonl')).find((e) => e.type === 'plan.ended')!
    expect((ended.payload as { detail?: string }).detail).toBe(
      "tickets 01 and 02 still conflict after the review's rewrite, and the builder meets it open: 02 still adds by title",
    )
    const sessions = readJsonl(join(repo, '.werk', 'pipeline.jsonl'))
      .filter((e) => e.type === 'step.ended' && e.payload.step === 'session')
      .map((e) => e.payload.name)
    expect(sessions).toContain('ticket-reviewer-2')
  })

  test('a reviewer that fails on the second read leaves the bodies as they are, and the plan goes on (#plan-tickets-review)', async () => {
    const repo = makeRepo()
    writeLog(repo, [{ id: 'root' }])
    const tickets = {
      '01': ticket({ title: 'List', cites: 'root', stories: '1' }),
      '02': ticket({ title: 'Add', cites: 'root', stories: '2' }),
    }
    const fixed = { '02': ticket({ title: 'Add', cites: 'root', stories: '2' }).replace('Add, end to end.', 'Add by card id, end to end.') }
    const finding = JSON.stringify([{ tickets: [2, 1], finding: '01 lists by card id, 02 adds by title' }])
    const fake = fakeClaude([
      SPEC_RULE,
      outlineRule(tickets),
      bodyRule(fixed, { match: 'These bodies must change' }),
      bodyRule(tickets),
      { role: 'ticket-reviewer', match: 'A first review found conflicts', result: 'not json at all' },
      { role: 'ticket-reviewer', result: finding },
    ])
    const out = JSON.parse((await runCli(repo, fake, ['plan', 'root'])).stdout)
    expect(out.ok).toBe(true)
    expect(out.planned).toEqual(['root/01', 'root/02'])
    expect(fake.calls().filter((c) => c.role === 'ticket-reviewer')).toHaveLength(2)
    expect(readFileSync(join(repo, DIR, '02.md'), 'utf8')).toContain('Add by card id, end to end.')
    const ended = readJsonl(join(repo, '.werk', 'board.jsonl')).find((e) => e.type === 'plan.ended')!
    expect((ended.payload as { detail?: string }).detail).toBeUndefined()
  })

  test('a reviewer with no conflict to rewrite reads nothing a second time', async () => {
    const repo = makeRepo()
    writeLog(repo, [{ id: 'root' }])
    const fake = fakeClaude(plannerRules({ '01': ticket({ title: 'List', cites: 'root', stories: '1, 2' }) }))
    await runCli(repo, fake, ['plan', 'root'])
    expect(fake.calls().filter((c) => c.role === 'ticket-reviewer')).toHaveLength(1)
  })

  test('a missing order edge the reviewer reports is added to the ticket with no rewrite, and the board holds it (#plan-tickets-review-order)', async () => {
    const repo = makeRepo()
    writeLog(repo, [{ id: 'root' }])
    const tickets = {
      '01': ticket({ title: 'Budget', cites: 'root', stories: '1' }),
      '02': ticket({ title: 'Spend', cites: 'root', stories: '2' }),
    }
    const order = JSON.stringify([
      { ticket: 2, needs: 1, finding: '02 applies the budget rules 01 builds' },
      { ticket: 2, needs: 'one', finding: 'malformed, ignored' },
    ])
    const fake = fakeClaude([SPEC_RULE, outlineRule(tickets), bodyRule(tickets), { role: 'ticket-reviewer', result: order }])
    const out = JSON.parse((await runCli(repo, fake, ['plan', 'root'])).stdout)
    expect(out.planned).toEqual(['root/01', 'root/02'])
    expect(fake.calls().filter((c) => c.role === 'body-writer')).toHaveLength(1)
    expect(fake.calls().filter((c) => c.role === 'ticket-reviewer')).toHaveLength(1)
    expect(fake.calls().find((c) => c.role === 'ticket-reviewer')!.prompt).toContain('{"ticket": 46, "needs": 42')
    const text = readFileSync(join(repo, DIR, '02.md'), 'utf8')
    expect(text).toStartWith('title: Spend\ncites: root\nblocked_by: 01\n')
    expect(text).toContain('Spend, end to end.')
    const planned = readJsonl(join(repo, '.werk', 'board.jsonl'))
      .filter((e) => e.type === 'ticket.planned')
      .map((e) => e.payload as { id: string; blockedBy: string[] })
    expect(planned.find((t) => t.id === 'root/02')!.blockedBy).toEqual(['root/01'])
  })

  test('an order edge that would make a cycle is not added, and the end detail names it (#plan-tickets-review-order)', async () => {
    const repo = makeRepo()
    writeLog(repo, [{ id: 'root' }])
    const tickets = {
      '01': ticket({ title: 'Budget', cites: 'root', stories: '1' }),
      '02': ticket({ title: 'Spend', cites: 'root', stories: '2', blocked: '01' }),
    }
    const order = JSON.stringify([{ ticket: 1, needs: 2, finding: '01 shows what 02 spends' }])
    const fake = fakeClaude([SPEC_RULE, outlineRule(tickets), bodyRule(tickets), { role: 'ticket-reviewer', result: order }])
    const out = JSON.parse((await runCli(repo, fake, ['plan', 'root'])).stdout)
    expect(out.planned).toEqual(['root/01', 'root/02'])
    expect(readFileSync(join(repo, DIR, '01.md'), 'utf8')).toStartWith('title: Budget\ncites: root\nblocked_by: \n')
    const ended = readJsonl(join(repo, '.werk', 'board.jsonl')).find((e) => e.type === 'plan.ended')!
    expect((ended.payload as { detail?: string }).detail).toBe(
      'ticket 01 uses what ticket 02 builds (01 shows what 02 spends), but a blocked_by on 02 would make a cycle, so it is not added.',
    )
  })

  test('an order edge that the shape check refuses is written as a soft order, and the ticket stays ready (#plan-tickets-review-order)', async () => {
    const repo = makeRepo()
    writeLog(repo, [{ id: 'root' }])
    // A chain of six, and a seventh ticket that uses what the sixth builds.
    const tickets = Object.fromEntries(
      nums(7).map((n, i) => [
        n,
        ticket({ title: `T${i + 1}`, cites: 'root', stories: i === 0 ? '1, 2' : '1', blocked: i > 0 && i < 6 ? nums(i)[i - 1] : '' }),
      ]),
    )
    const order = JSON.stringify([{ ticket: 7, needs: 6, finding: '07 uses the export of 06' }])
    const fake = fakeClaude([SPEC_RULE, outlineRule(tickets), bodyRule(tickets), { role: 'ticket-reviewer', result: order }])
    const out = JSON.parse((await runCli(repo, fake, ['plan', 'root'])).stdout)
    expect(out.planned).toHaveLength(7)
    expect(readFileSync(join(repo, DIR, '07.md'), 'utf8')).toStartWith('title: T7\ncites: root\nblocked_by: \nafter: 06\nstories: 1\n')
    const events = readJsonl(join(repo, '.werk', 'board.jsonl'))
    const last = foldBoard(readBoard(join(repo, '.werk', 'board.jsonl'))).tickets.get('root/07')!
    expect(last).toMatchObject({ column: 'ready', blockedBy: [], after: ['root/06'], openBlockers: [] })
    expect((events.find((e) => e.type === 'plan.ended')!.payload as { detail?: string }).detail).toBeUndefined()
  })

  test('a new ticket starts with no held-out steps, even when an earlier board left some under its number', async () => {
    const repo = makeRepo()
    writeLog(repo, [{ id: 'root' }])
    const dir = join(repo, '.werk', 'heldout', 'root')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, '01.steps.md'), 'Scenario: an old ticket\nGiven x\nWhen y\nThen z\n')
    writeFileSync(join(dir, '01.sources.json'), '{}')
    const fake = fakeClaude(plannerRules({ '01': ticket({ title: 'List', cites: 'root', stories: '1, 2' }) }))
    await runCli(repo, fake, ['plan', 'root'])
    expect(existsSync(join(dir, '01.steps.md'))).toBe(false)
    expect(existsSync(join(dir, '01.sources.json'))).toBe(false)
  })

  test('writes a spec, then tickets from it, and puts each valid ticket on the board', async () => {
    const repo = makeRepo()
    writeLog(repo, [{ id: 'root' }, { id: 'kid', parent: 'root', dependsOn: ['root'] }])
    const fake = fakeClaude(
      plannerRules({
        '01': ticket({ title: 'List', cites: 'root', stories: '1' }),
        '02': ticket({ title: 'Add', cites: 'kid', blocked: '01', stories: '2' }),
      }),
    )
    const r = await runCli(repo, fake, ['plan', 'root'])
    expect(r.code).toBe(0)
    const out = JSON.parse(r.stdout)
    expect(out.ok).toBe(true)
    expect(out.planned).toEqual(['root/01', 'root/02'])
    expect(out.checks.find((c: { file: string }) => c.file === '(stories)').detail).toBe('every one of 2 stories is delivered')

    const board = readJsonl(join(repo, '.werk', 'board.jsonl'))
    expect(board.filter((e) => e.type === 'ticket.planned').map((e) => e.payload)).toEqual([
      { id: 'root/01', run: 'root', file: '.werk/tickets/root/01.md', title: 'List', blockedBy: [] },
      { id: 'root/02', run: 'root', file: '.werk/tickets/root/02.md', title: 'Add', blockedBy: ['root/01'] },
    ])
    // #ui-board-plan: the plan's start, each step with its agent log, and its end.
    expect(
      board.filter((e) => e.type.startsWith('plan.')).map((e) => [e.type, e.payload as { step?: string; result?: string; log?: string }]),
    ).toEqual([
      ['plan.started', expect.objectContaining({ run: 'root' })],
      ['plan.step', { run: 'root', step: 'spec', log: '.werk/plans/root/1/spec-writer.jsonl' }],
      ['plan.step', { run: 'root', step: 'tickets', log: '.werk/plans/root/1/outline-writer.jsonl' }],
      ['plan.step', { run: 'root', step: 'checks' }],
      ['plan.ended', { run: 'root', result: 'ok', planned: ['root/01', 'root/02'], archived: [] }],
    ])
    // #plan-ticket-watch: each ticket's cited cards, as the plan read them.
    const cites = board
      .filter((e) => e.type === 'ticket.cites')
      .map((e) => e.payload as { id: string; cards: Record<string, { deps: string[] }> })
    expect(cites.map((c) => [c.id, Object.keys(c.cards)])).toEqual([
      ['root/01', ['root']],
      ['root/02', ['kid']],
    ])
    expect(cites[1].cards.kid.deps).toEqual(['root'])

    // The outline writer works from the spec, with the story numbers it must cover.
    const [specCall, ticketCall] = fake.calls()
    expect(specCall.prompt).toContain('<spec-template>')
    expect(ticketCall.prompt).toContain('People lose track.')
    expect(ticketCall.prompt).toContain('delivered by at least one ticket: 1, 2')
    // #build-parallel, #how-modules: the writer names the modules, small ones, and
    // knows that a shared one keeps two tickets from building at once.
    expect(ticketCall.prompt).toContain('"touches": ["<module name>"]')
    expect(ticketCall.prompt).toContain('Two tickets that share a module never build at the same time')
    expect(ticketCall.prompt).toContain('small, single-purpose modules')

    // #plan-stage: an answer no card gives becomes a proposed card under the subtree.
    const g = fold(readJsonl(join(repo, '.werk', 'log.jsonl')))
    expect(g.proposed.has('root-store')).toBe(true)
    expect(g.nodes.get('root-store')).toMatchObject({ title: 'Items are kept in one JSON file', who: 'me' })
    expect(g.ghostEdges).toContainEqual({ from: 'root-store', to: 'root', type: 'refines' })
    expect(out.proposed).toEqual([{ id: 'root-store', ok: true, detail: expect.stringContaining('proposed card root-store') }])

    // #plan-ticket-checks: one record per ticket file, with one named result per check.
    const record = JSON.parse(readFileSync(join(repo, '.werk', 'tickets', 'root', 'checks.json'), 'utf8'))
    expect(record.map((r: { file: string }) => r.file)).toEqual(['01.md', '02.md'])
    expect(record[0].chars).toBeGreaterThan(0)
    expect(record[0].checks.map((c: { check: string; ok: boolean }) => [c.check, c.ok])).toEqual([
      ['title', true],
      ['shape', true],
      ['size', true],
      ['what-to-build', true],
      ['acceptance', true],
      ['no-file-paths', true],
      ['make-targets', true],
      ['touches', true],
    ])
  })

  test('a second plan of the subtree extends the first: open tickets in place, a started one untouched, an unneeded one archived (#plan-extend)', async () => {
    const repo = makeRepo()
    writeLog(repo, [{ id: 'root' }, { id: 'kid', parent: 'root' }])
    const first = fakeClaude(
      plannerRules({
        '01': ticket({ title: 'List', cites: 'root', stories: '1' }),
        '02': ticket({ title: 'Add', cites: 'kid', stories: '2' }),
        '03': ticket({ title: 'Extra', cites: 'kid', stories: '' }),
      }),
    )
    expect((await runCli(repo, first, ['plan', 'root'])).code).toBe(0)
    const boardPath = join(repo, '.werk', 'board.jsonl')
    appendBoard('ticket.moved', { id: 'root/01', to: 'building' }, { path: boardPath })
    const started = readFileSync(join(repo, '.werk', 'tickets', 'root', '01.md'), 'utf8')

    // The outline rewrites 02, adds 04 and leaves 03 out. A body writer also writes over 01.
    const next = {
      '02': ticket({ title: 'Add an item', cites: 'kid', stories: '2' }),
      '04': ticket({ title: 'Edit', cites: 'kid', blocked: '02', stories: '' }),
    }
    const second = fakeClaude([
      { match: 'You are the spec writer', files: { '.werk/specs/root.md': SPEC, '.werk/specs/root.decisions.json': '[]' } },
      // 03 is dropped with a reason; 01 is listed too, but it started to build, so it stays.
      outlineRule(next, {
        files: {
          [`${DIR}/outline.json`]: outlineOf(next),
          '.werk/specs/root.ticket-decisions.json': '[]',
          [`${DIR}/archive.json`]: JSON.stringify([{ num: 3, reason: 'Adding an item covers it.' }, 1]),
        },
      }),
      bodyRule({ ...next, '01': ticket({ title: 'Changed while building', cites: 'root', stories: '1' }) }),
      REVIEW_OK,
    ])
    const r = await runCli(repo, second, ['plan', 'root'])
    expect(r.code).toBe(0)
    const out = JSON.parse(r.stdout)
    expect(out.run).toBe('root')
    expect(out.planned).toEqual(['root/02', 'root/04'])
    expect(out.archived).toEqual(['root/03'])

    // Both writers saw what the first plan left.
    const [specCall, ticketCall, bodyCall] = second.calls()
    expect(specCall.prompt).toContain('## The current spec of this subtree')
    expect(ticketCall.prompt).toContain('Started to build (building, merging, done): 01.')
    expect(ticketCall.prompt).toContain('Open (ready, blocked): 02, 03.')
    expect(ticketCall.prompt).toContain('from 04 up')
    // The body writer of a rewritten open ticket reads its current text.
    expect(bodyCall.prompt).toContain('## The current text of tickets you rewrite\n\n### 02.md\n\ntitle: Add')

    // The ticket that started to build keeps its text; the archive list is consumed.
    expect(readFileSync(join(repo, '.werk', 'tickets', 'root', '01.md'), 'utf8')).toBe(started)
    expect(existsSync(join(repo, DIR, 'archive.json'))).toBe(false)

    const b = foldBoard(readBoard(boardPath))
    expect([...b.tickets.keys()]).toEqual(['root/01', 'root/02', 'root/03', 'root/04'])
    expect(b.tickets.get('root/01')).toMatchObject({ title: 'List', column: 'building' })
    expect(b.tickets.get('root/02')).toMatchObject({ title: 'Add an item', column: 'ready' })
    expect(b.tickets.get('root/03')).toMatchObject({ archived: true, reason: 'Adding an item covers it.' })
    expect(b.tickets.get('root/04')).toMatchObject({ column: 'blocked', blockedBy: ['root/02'] })

    // #ms-store-scope: each plan's start lists the cards it read, with tier and log position.
    const all = readJsonl(join(repo, '.werk', 'pipeline.jsonl'))
    // #ui-board: each writer session also records its start, with the transcript it writes.
    const starts = all.filter((e) => e.type === 'step.started' && e.payload.step === 'session')
    const pipeline = all.filter((e) => !starts.includes(e))
    expect(starts.map((e) => [e.payload.name, e.payload.file])).toEqual(
      pipeline.filter((e) => e.payload.step === 'session').map((e) => [e.payload.name, e.payload.file]),
    )
    expect(pipeline.map((e) => [e.type, e.payload.step, e.payload.name])).toEqual([
      ['step.started', 'plan', undefined],
      ['step.ended', 'session', 'spec-writer'],
      ['step.ended', 'session', 'outline-writer'],
      ['step.ended', 'session', 'body-writer-1'],
      ['step.ended', 'session', 'ticket-reviewer'],
      ['step.ended', 'plan', undefined],
      ['step.started', 'plan', undefined],
      ['step.ended', 'session', 'spec-writer'],
      ['step.ended', 'session', 'outline-writer'],
      ['step.ended', 'session', 'body-writer-1'],
      ['step.ended', 'session', 'ticket-reviewer'],
      ['step.ended', 'plan', undefined],
    ])
    // #ms-cost, #ms-store-detail: each writer session names its own transcript and the spec.
    expect(pipeline[7].payload).toMatchObject({
      build: 'root@11',
      ticket: 'root',
      result: 'ok',
      file: '.werk/plans/root/11/spec-writer.jsonl',
    })
    expect(pipeline[6].payload).toMatchObject({
      subtree: 'root',
      scope: [
        { id: 'root', tier: 1, seq: expect.any(Number) },
        { id: 'kid', tier: 1, seq: expect.any(Number) },
      ],
      size: { tier1: 2, tier2: 0, chars: expect.any(Number) },
    })
    // #ms-store-plancopy: each plan's end names its copy, which holds only what it changed.
    expect(pipeline[5].payload).toMatchObject({ plan: 1, result: 'ok', file: '.werk/plans/root/1' })
    expect(pipeline[11].payload).toMatchObject({ plan: 11, result: 'ok', file: '.werk/plans/root/11' })
    const first1 = join(repo, '.werk', 'plans', 'root', '1')
    expect(JSON.parse(readFileSync(join(first1, 'copy.json'), 'utf8'))).toEqual({
      spec: 'new',
      tickets: { '01': 'new', '02': 'new', '03': 'new' },
    })
    const copy3 = join(repo, '.werk', 'plans', 'root', '11')
    expect(JSON.parse(readFileSync(join(copy3, 'copy.json'), 'utf8'))).toEqual({
      spec: 'kept',
      tickets: { '02': 'changed', '03': 'archived', '04': 'new' },
    })
    expect(readFileSync(join(copy3, '02.md'), 'utf8')).toContain('Add an item')
    expect(existsSync(join(copy3, 'spec.md'))).toBe(false)
    expect(existsSync(join(copy3, '01.md'))).toBe(false)
  })

  test("both writers read the target's main line in a checkout of its own, and a done ticket covers only what that code delivers (#plan-reads-target)", async () => {
    const repo = makeRepo()
    writeLog(repo, [{ id: 'root' }, { id: 'kid', parent: 'root' }])
    const target = makeRepo({ 'src/list.ts': 'export const list = []\n' })
    git(target, 'checkout', '-q', '-b', 'side')
    appendBoard('project.target', { repo: realpathSync(target) }, { path: join(repo, '.werk', 'board.jsonl') })
    const first = fakeClaude(
      plannerRules({
        '01': ticket({ title: 'List', cites: 'root', stories: '1' }),
        '02': ticket({ title: 'Add', cites: 'kid', stories: '2' }),
      }),
    )
    expect((await runCli(repo, first, ['plan', 'root'])).code).toBe(0)
    for (const to of ['building', 'merging', 'done'] as const)
      appendBoard('ticket.moved', { id: 'root/01', to }, { path: join(repo, '.werk', 'board.jsonl') })

    const second = fakeClaude(plannerRules({ '02': ticket({ title: 'Add', cites: 'kid', stories: '2' }) }))
    expect((await runCli(repo, second, ['plan', 'root'])).code).toBe(0)
    const [specCall, ticketCall] = second.calls()
    const code = specCall.argv[specCall.argv.indexOf('--add-dir') + 1]
    expect(specCall.prompt).toContain(`## The code that exists now\n\nThe project's main line is checked out at ${code}.`)
    expect(ticketCall.argv[ticketCall.argv.indexOf('--add-dir') + 1]).toBe(code)
    expect(ticketCall.prompt).toContain('They count as cover only for what the code delivers')
    // The checkout is the main line, not the branch the target has checked out, and it is gone
    // once the plan ends.
    expect(git(target, 'rev-parse', 'side')).toBe(git(target, 'rev-parse', 'main'))
    expect(existsSync(code)).toBe(false)
    expect(git(target, 'worktree', 'list').split('\n')).toHaveLength(1)
  })

  test('a project with no target plans from the cards alone (#plan-reads-target)', async () => {
    const repo = makeRepo()
    writeLog(repo, [{ id: 'root' }])
    const fake = fakeClaude(plannerRules({ '01': ticket({ title: 'List', cites: 'root', stories: '1, 2' }) }))
    expect((await runCli(repo, fake, ['plan', 'root'])).code).toBe(0)
    for (const call of fake.calls()) {
      expect(call.argv).not.toContain('--add-dir')
      expect(call.prompt).not.toContain('## The code that exists now')
    }
  })

  test('plan refuses --run: the subtree id is the key', async () => {
    const repo = makeRepo()
    writeLog(repo, [{ id: 'root' }])
    const r = await runCli(repo, fakeClaude([]), ['plan', 'root', '--run', 'x'])
    expect(r.code).not.toBe(0)
    expect(r.stderr).toContain('plan takes no --run')
  })

  test('a failed blocked_by check puts the tickets it names in blocked, with the check as the reason', async () => {
    const repo = makeRepo()
    writeLog(repo, [{ id: 'root' }, { id: 'kid', parent: 'root', dependsOn: ['root'] }, { id: 'other', parent: 'root' }])
    const fake = fakeClaude(
      plannerRules({
        '01': ticket({ title: 'List', cites: 'root', stories: '1' }),
        '02': ticket({ title: 'Add', cites: 'kid', stories: '2', blocked: '7' }),
        '03': ticket({ title: 'Other', cites: 'other', stories: '' }),
      }),
    )
    const r = await runCli(repo, fake, ['plan', 'root'])
    expect(r.code).toBe(1)
    expect(JSON.parse(r.stdout).planned).toEqual(['root/01', 'root/02', 'root/03'])
    const moved = readJsonl(join(repo, '.werk', 'board.jsonl')).filter((e) => e.type === 'ticket.moved')
    // Only the ticket with the blocker that is not in the set: the others are not wrong.
    expect(moved.map((e) => e.payload)).toEqual([
      {
        id: 'root/02',
        to: 'blocked',
        reason: expect.stringContaining('set check blocked_by failed: no such ticket: 02.md → 7'),
        check: 'blocked_by',
      },
    ])
  })

  test('a later plan whose checks pass for a held ticket lifts the hold, and the ticket waits only on its blockers (#plan-shape)', async () => {
    const repo = makeRepo()
    writeLog(repo, [{ id: 'root' }])
    const plan = (blocked: string) =>
      runCli(
        repo,
        fakeClaude(
          plannerRules({
            '01': ticket({ title: 'List', cites: 'root', stories: '1' }),
            '02': ticket({ title: 'Add', cites: 'root', stories: '2', blocked }),
          }),
        ),
        ['plan', 'root'],
      )
    await plan('7')
    expect(foldBoard(readBoard(join(repo, '.werk', 'board.jsonl'))).tickets.get('root/02')!.heldBy).toBe('blocked_by')
    await plan('01')
    const t = foldBoard(readBoard(join(repo, '.werk', 'board.jsonl'))).tickets.get('root/02')!
    expect(t).toMatchObject({ column: 'blocked', openBlockers: ['root/01'] })
    expect(t.heldBy).toBeUndefined()
  })

  test('a stale or postponed card is out of the scope: not shown, not required to be cited', async () => {
    const repo = makeRepo()
    writeLog(
      repo,
      [
        { id: 'root' },
        { id: 'base' },
        { id: 'mid', dependsOn: ['base'] },
        { id: 'kid', parent: 'root', dependsOn: ['mid'], body: 'the stale body' },
        { id: 'pbase' },
        { id: 'pmid', dependsOn: ['pbase'] },
        { id: 'pkid', parent: 'root', dependsOn: ['pmid'], body: 'the postponed body' },
      ],
      [
        // A stale mark goes one hop (#map-marks), so the reopen is on the card kid depends on.
        { type: 'reopened', payload: { id: 'mid', reason: 'invalidated' } },
        { type: 'reopened', payload: { id: 'pbase', reason: 'postponed' } },
      ],
    )
    const g = fold(readJsonl(join(repo, '.werk', 'log.jsonl')))
    expect([g.stale.has('kid'), g.postponed.has('pkid')]).toEqual([true, true])
    const fake = fakeClaude(plannerRules({ '01': ticket({ title: 'List', cites: 'root', stories: '1, 2' }) }))
    const r = await runCli(repo, fake, ['plan', 'root'])
    expect(r.code).toBe(0)
    expect(JSON.parse(r.stdout).checks).toContainEqual({
      file: '(coverage)',
      check: 'cards-cited',
      ok: true,
      detail: 'every decided card is cited',
    })
    const [specCall] = fake.calls()
    expect(specCall.prompt).not.toContain('the stale body')
    expect(specCall.prompt).not.toContain('the postponed body')
  })

  test('the spec writer runs under the silence limit (#build-overseer)', async () => {
    const repo = makeRepo()
    writeLog(repo, [{ id: 'root' }])
    const fake = fakeClaude([{ match: 'You are the spec writer', hangMs: 5000 }])
    const r = await runCli(repo, fake, ['plan', 'root', '--silence', '0.3'])
    expect(r.code).toBe(1)
    expect(JSON.parse(r.stdout)).toMatchObject({
      ok: false,
      reason: 'agent-error',
      step: 'spec',
      error: expect.stringContaining('no event'),
    })
  })

  test('a spec with no user stories stops the run before the ticket writer', async () => {
    const repo = makeRepo()
    writeLog(repo, [{ id: 'root' }])
    const fake = fakeClaude([
      {
        match: 'You are the spec writer',
        files: { '.werk/specs/root.md': '## Problem Statement\n\nx\n', '.werk/specs/root.decisions.json': '[]' },
      },
    ])
    const r = await runCli(repo, fake, ['plan', 'root'])
    expect(r.code).toBe(1)
    expect(JSON.parse(r.stdout)).toMatchObject({ ok: false, reason: 'spec-invalid' })
    expect(fake.calls()).toHaveLength(1)
  })

  test('stops before any agent call when the subtree holds an open card', async () => {
    const repo = makeRepo()
    writeLog(repo, [{ id: 'root' }, { id: 'kid', parent: 'root', status: 'open' }])
    const fake = fakeClaude([])
    const r = await runCli(repo, fake, ['plan', 'root'])
    expect(JSON.parse(r.stdout)).toEqual({ ok: false, reason: 'blocked', blockedBy: ['kid'] })
    expect(fake.calls()).toHaveLength(0)
    // The plan still records its start and end, with no copy: no writer ran.
    const pipeline = readJsonl(join(repo, '.werk', 'pipeline.jsonl'))
    expect(pipeline.map((e) => [e.type, e.payload.result, e.payload.file])).toEqual([
      ['step.started', undefined, undefined],
      ['step.ended', 'blocked', undefined],
    ])
  })
  test('a card the subtree links is in scope: read in full and cited like a subtree card', async () => {
    const repo = makeRepo()
    writeLog(repo, [
      { id: 'root', body: 'Builds #ref.' },
      { id: 'dep', body: 'the dep body' },
      { id: 'ref', body: 'the ref body' },
      { id: 'far', body: 'two hops out' },
      { id: 'kid', parent: 'root', dependsOn: ['dep'] },
      { id: 'other', dependsOn: ['far'] },
    ])
    const fake = fakeClaude(plannerRules({ '01': ticket({ title: 'List', cites: 'root, kid', stories: '1, 2' }) }))
    const r = await runCli(repo, fake, ['plan', 'root'])
    const out = JSON.parse(r.stdout)
    expect(out.checks).toContainEqual({ file: '(coverage)', check: 'cards-cited', ok: false, detail: 'not cited: ref, dep' })
    const [specCall] = fake.calls()
    expect(specCall.prompt).toContain('## Cards the subtree links')
    expect(specCall.prompt).toContain('the dep body')
    expect(specCall.prompt).toContain('the ref body')
    expect(specCall.prompt).not.toContain('two hops out')
  })

  test('an open card the subtree links stops the run before any agent call', async () => {
    const repo = makeRepo()
    writeLog(repo, [
      { id: 'root', dependsOn: ['dep'] },
      { id: 'dep', status: 'open' },
    ])
    const fake = fakeClaude([])
    const r = await runCli(repo, fake, ['plan', 'root'])
    expect(JSON.parse(r.stdout)).toEqual({ ok: false, reason: 'blocked', blockedBy: ['dep'] })
    expect(fake.calls()).toHaveLength(0)
  })

  test('an agent error at the spec step stops the run before the ticket writer', async () => {
    const repo = makeRepo()
    writeLog(repo, [{ id: 'root' }])
    const fake = fakeClaude([{ match: 'You are the spec writer', exitCode: 1, stderr: 'spec writer crashed' }])
    const r = await runCli(repo, fake, ['plan', 'root'])
    expect(r.code).toBe(1)
    expect(JSON.parse(r.stdout)).toEqual({ ok: false, reason: 'agent-error', step: 'spec', error: 'spec writer crashed' })
    expect(fake.calls()).toHaveLength(1)
    // #ui-board-plan: the board shows the plan stopped, with the failed step. No ticket.
    const board = readJsonl(join(repo, '.werk', 'board.jsonl'))
    expect(board.filter((e) => !e.type.startsWith('plan.'))).toEqual([])
    expect(board.at(-1)).toMatchObject({
      type: 'plan.ended',
      payload: { run: 'root', result: 'agent-error', step: 'spec', detail: 'spec writer crashed' },
    })
  })

  test('an agent error at the ticket step puts nothing on the board', async () => {
    const repo = makeRepo()
    writeLog(repo, [{ id: 'root' }])
    const fake = fakeClaude([
      SPEC_RULE,
      outlineRule({ '01': ticket({ title: 'List', cites: 'root', stories: '1, 2' }) }, { exitCode: 1, stderr: 'outline writer crashed' }),
    ])
    const r = await runCli(repo, fake, ['plan', 'root'])
    expect(r.code).toBe(1)
    expect(JSON.parse(r.stdout)).toEqual({ ok: false, reason: 'agent-error', step: 'tickets', error: 'outline writer crashed' })
    expect(fake.calls()).toHaveLength(2)
    // The outline it wrote before it failed is not planned.
    const board = readJsonl(join(repo, '.werk', 'board.jsonl'))
    expect(board.filter((e) => !e.type.startsWith('plan.'))).toEqual([])
    expect(board.at(-1)).toMatchObject({ type: 'plan.ended', payload: { result: 'agent-error', step: 'tickets' } })
  })

  // #plan-answers: a missing or malformed answers file stops the plan before
  // the next writer starts.
  test('a malformed answers file of the spec writer stops the plan before the ticket writer', async () => {
    const repo = makeRepo()
    writeLog(repo, [{ id: 'root' }])
    const fake = fakeClaude([
      { match: 'You are the spec writer', files: { '.werk/specs/root.md': SPEC, '.werk/specs/root.decisions.json': '[{"id": "root-x",' } },
    ])
    await runCli(repo, fake, ['plan', 'root'])
    const board = readJsonl(join(repo, '.werk', 'board.jsonl'))
    expect(board.at(-1)).toMatchObject({ type: 'plan.ended', payload: { result: 'agent-error', step: 'spec' } })
    expect(board.at(-1).payload.detail).toMatch(/root\.decisions\.json is not valid JSON: /)
    expect(fold(readJsonl(join(repo, '.werk', 'log.jsonl'))).proposed.size).toBe(0)
  })

  test('an outline writer that writes no answers file fails the plan, and an empty list does not', async () => {
    const repo = makeRepo()
    writeLog(repo, [{ id: 'root' }])
    const one = { '01': ticket({ title: 'List', cites: 'root', stories: '1, 2' }) }
    const fake = fakeClaude([
      { match: 'You are the spec writer', files: { '.werk/specs/root.md': SPEC, '.werk/specs/root.decisions.json': '[]' } },
      outlineRule(one, { files: { [`${DIR}/outline.json`]: outlineOf(one) } }),
      bodyRule(one),
      REVIEW_OK,
    ])
    await runCli(repo, fake, ['plan', 'root'])
    const board = readJsonl(join(repo, '.werk', 'board.jsonl'))
    expect(board.at(-1)).toMatchObject({ type: 'plan.ended', payload: { result: 'agent-error', step: 'tickets' } })
    expect(board.at(-1).payload.detail).toMatch(/wrote no answers file/)
  })
})
