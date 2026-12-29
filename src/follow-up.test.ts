import { describe, expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { appendBoard, foldBoard, readBoard } from './board.ts'
import { fold } from './fold.ts'
import { fileDecisionFollowUp, fileGapFollowUp, fileRedCheckFollowUp } from './follow-up.ts'
import { extendFollowUp, fileFollowUps } from './heldout.ts'
import { parseSteps } from './heldout-text.ts'
import { openFollowUp } from './run-state.ts'
import { checkTicketFile, MAX_TICKET_CHARS, parseTicket } from './ticket.ts'
import type { Event } from './types.ts'

/** A map with decided cards a and b. */
const map = () =>
  fold(
    ['a', 'b'].map(
      (id, i) =>
        ({
          seq: i + 1,
          at: `t${i}`,
          actor: 'agent',
          type: 'node.added',
          payload: { id, kind: 'card', title: id, why: `why ${id}`, status: 'decided' },
        }) as Event,
    ),
  )

describe('fileDecisionFollowUp (#st-followup-one-open)', () => {
  const setup = () => {
    const cwd = mkdtempSync(join(tmpdir(), 'werk-followup-'))
    mkdirSync(join(cwd, '.werk', 'tickets', 'r1'), { recursive: true })
    const boardPath = join(cwd, '.werk', 'board.jsonl')
    writeFileSync(
      join(cwd, '.werk', 'tickets', 'r1', '01.md'),
      'title: T\ncites: a\nblocked_by:\nstories:\ntouches: x\n\n## What to build\n\nBuild.\n\n## Acceptance criteria\n\n- [ ] ok\n\n## Checks\n\n- `make test`\n',
    )
    appendBoard(
      'ticket.planned',
      { id: 'r1/01', run: 'r1', file: '.werk/tickets/r1/01.md', title: 'T', blockedBy: [] },
      { path: boardPath },
    )
    for (const to of ['building', 'merging', 'done'] as const) appendBoard('ticket.moved', { id: 'r1/01', to }, { path: boardPath })
    const board = () => foldBoard(readBoard(boardPath))
    return { cwd, boardPath, board }
  }

  test('a second change files no second ticket while the first has not started', () => {
    const { cwd, boardPath, board } = setup()
    const live = () => true
    const first = fileDecisionFollowUp(cwd, { of: board().tickets.get('r1/01')!, changes: ['#a removed'], g: map(), live, boardPath })!
    const open = openFollowUp([...board().tickets.values()], 'r1/01', 'rework')!
    const second = fileDecisionFollowUp(cwd, {
      of: board().tickets.get('r1/01')!,
      changes: ['#a removed', '#b reworded'],
      g: map(),
      live,
      boardPath,
      open: open.ticket,
    })
    expect(second).toBe(first)
    expect([...board().tickets.keys()]).toEqual(['r1/01', first])
    const text = readFileSync(join(cwd, board().tickets.get(first)!.file), 'utf8')
    expect(text).toContain('#a removed')
    expect(text).toContain('#b reworded')
  })

  test('a rework that has started is left alone, and the next change files a new ticket', () => {
    const { cwd, boardPath, board } = setup()
    const live = () => true
    const first = fileDecisionFollowUp(cwd, { of: board().tickets.get('r1/01')!, changes: ['#a removed'], g: map(), live, boardPath })!
    appendBoard('ticket.moved', { id: first, to: 'building' }, { path: boardPath })
    expect(openFollowUp([...board().tickets.values()], 'r1/01', 'rework')?.started).toBe(true)
    const second = fileDecisionFollowUp(cwd, { of: board().tickets.get('r1/01')!, changes: ['#b reworded'], g: map(), live, boardPath })
    expect(second).not.toBe(first)
  })
})

describe('extendFollowUp (#st-followup-one-open)', () => {
  test('a later red step joins the open follow-up: its file and its steps hold both', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'werk-extend-'))
    mkdirSync(join(cwd, '.werk', 'tickets', 'r1'), { recursive: true })
    const boardPath = join(cwd, '.werk', 'board.jsonl')
    writeFileSync(join(cwd, '.werk', 'tickets', 'r1', '01.md'), 'title: T\n')
    const step = (id: string) => ({ id, ticket: 'r1/01', text: `Scenario: path ${id}\nGiven a\nWhen b\nThen c` })
    appendBoard('ticket.planned', { id: 'r1/01', run: 'r1', file: 'x', title: 'T', blockedBy: [] }, { path: boardPath })
    const of = foldBoard(readBoard(boardPath)).tickets.get('r1/01')!
    const [filed] = fileFollowUps(map(), cwd, {
      run: 'r1',
      of,
      steps: [step('01.1')],
      cites: ['a'],
      checks: ['make test'],
      touches: ['x'],
      boardPath,
    })
    const id = filed!
    const open = foldBoard(readBoard(boardPath)).tickets.get(id)!
    expect(extendFollowUp(cwd, { open, of, steps: [step('01.1'), step('01.2')], cites: ['a'], checks: ['make test'], boardPath })).toBe(id)
    const after = foldBoard(readBoard(boardPath)).tickets
    expect([...after.keys()]).toEqual(['r1/01', id])
    expect(after.get(id)).toMatchObject({ steps: ['01.1', '01.2'], title: 'Follow-up for r1/01: 01.1, 01.2' })
    const text = readFileSync(join(cwd, open.file), 'utf8')
    expect(text).toContain('path 01.1')
    expect(text).toContain('path 01.2')
  })
})

describe('a follow-up goes on the board through the one-ticket place (#build-followup-file)', () => {
  const SOURCE =
    'title: T\ncites: a\nblocked_by:\nstories:\ntouches: x\n\n## What to build\n\nBuild.\n\n## Acceptance criteria\n\n- [ ] ok\n\n## Checks\n\n- `make test`\n'
  const setup = (source = SOURCE) => {
    const cwd = mkdtempSync(join(tmpdir(), 'werk-followup-place-'))
    mkdirSync(join(cwd, '.werk', 'tickets', 'r1'), { recursive: true })
    const boardPath = join(cwd, '.werk', 'board.jsonl')
    writeFileSync(join(cwd, '.werk', 'tickets', 'r1', '01.md'), source)
    appendBoard(
      'ticket.planned',
      { id: 'r1/01', run: 'r1', file: '.werk/tickets/r1/01.md', title: 'T', blockedBy: [] },
      { path: boardPath },
    )
    for (const to of ['building', 'merging', 'done'] as const) appendBoard('ticket.moved', { id: 'r1/01', to }, { path: boardPath })
    return {
      cwd,
      boardPath,
      ticket: parseTicket('01.md', source)!,
      events: () => readBoard(boardPath),
      board: () => foldBoard(readBoard(boardPath)),
    }
  }

  test('a placed follow-up names its source and records the version of each card it cites', () => {
    const { cwd, boardPath, ticket, board } = setup()
    const id = fileGapFollowUp(cwd, {
      g: map(),
      of: 'r1/01',
      run: 'r1',
      gaps: [{ card: 'a', gap: 'one case is missing' }],
      ticket,
      boardPath,
    })
    expect(id).toBe('r1/02')
    const t = board().tickets.get(id)!
    expect(t).toMatchObject({ followUpOf: 'r1/01', blockedBy: ['r1/01'] })
    expect(Object.keys(t.cites ?? {})).toEqual(['a'])
  })

  test('placing a follow-up runs no set check and touches no other ticket of the subtree', () => {
    const { cwd, boardPath, ticket, events, board } = setup()
    // An open ticket that a failed set check holds, with a file that would fail its own checks.
    writeFileSync(join(cwd, '.werk', 'tickets', 'r1', '03.md'), 'title: Broken\n')
    appendBoard(
      'ticket.planned',
      { id: 'r1/03', run: 'r1', file: '.werk/tickets/r1/03.md', title: 'Broken', blockedBy: [] },
      { path: boardPath },
    )
    appendBoard(
      'ticket.moved',
      { id: 'r1/03', to: 'blocked', reason: 'set check blocked_by failed: cycle', check: 'blocked_by' },
      { path: boardPath },
    )
    const before = events().length
    const id = fileGapFollowUp(cwd, { g: map(), of: 'r1/01', run: 'r1', gaps: [{ card: 'a', gap: 'gap' }], ticket, boardPath })!
    expect(
      events()
        .slice(before)
        .every((e) => (e.payload as { id?: string }).id === id),
    ).toBe(true)
    expect(board().tickets.get('r1/03')).toMatchObject({ column: 'blocked', heldBy: 'blocked_by' })
  })

  test('a follow-up that fails its own checks is on the board parked, with the reason', () => {
    const { cwd, boardPath, board } = setup()
    const noTouches = parseTicket('01.md', SOURCE.replace('touches: x', 'touches:'))!
    const id = fileGapFollowUp(cwd, { g: map(), of: 'r1/01', run: 'r1', gaps: [{ card: 'a', gap: 'gap' }], ticket: noTouches, boardPath })
    expect(id).toBe('r1/02')
    const t = board().tickets.get(id)!
    expect(t).toMatchObject({ column: 'blocked', heldBy: 'stuck', followUpOf: 'r1/01' })
    expect(t.reason).toStartWith('stuck: the ticket checks refused it: touches:')
    expect(Object.keys(t.cites ?? {})).toEqual(['a'])
    expect(readFileSync(join(cwd, t.file), 'utf8')).toContain('> gap')
    const record = JSON.parse(readFileSync(join(cwd, '.werk', 'tickets', 'r1', 'checks.json'), 'utf8'))
    expect(record).toEqual([
      expect.objectContaining({
        file: '02.md',
        checks: expect.arrayContaining([expect.objectContaining({ check: 'touches', ok: false })]),
      }),
    ])
  })

  test('a quoted gap or check output keeps its paths and addresses, and the follow-up passes', () => {
    const { cwd, boardPath, ticket, board } = setup()
    // The output that once kept two follow-ups off the board: web addresses in test names, a
    // path, a fence and a heading of the output itself.
    const output = [
      '(pass) /shown/%2e%2e/secret.png is served nothing',
      '```',
      '## Checks',
      '- `rm -rf src/a.ts`',
      'files: src/lib/run.test.ts',
      '```',
      '    at run (/Users/ana/app/src/lib/run.ts:40:3)',
    ].join('\n')
    const failed = [{ cmd: 'make test', tail: output }]
    const id = fileRedCheckFollowUp(cwd, { g: map(), of: 'r1/01', run: 'r1', failed, ticket, boardPath })
    expect(board().tickets.get(id)).toMatchObject({ followUpOf: 'r1/01', column: 'ready' })
    const text = readFileSync(join(cwd, board().tickets.get(id)!.file), 'utf8')
    expect(text).toContain(output)
    expect(parseTicket('02.md', text)!.checks).toEqual(['make test'])
    const gapText = 'the empty case is missing in web/board.js.\n## Checks\nSee /api/cards.json.'
    const gap = fileGapFollowUp(cwd, { g: map(), of: 'r1/01', run: 'r1', gaps: [{ card: 'a', gap: gapText }], ticket, boardPath })
    expect(board().tickets.get(gap)?.heldBy).toBeUndefined()
    expect(readFileSync(join(cwd, board().tickets.get(gap)!.file), 'utf8')).toContain(
      '- #a:\n\n  > the empty case is missing in web/board.js.\n  > ## Checks\n  > See /api/cards.json.\n',
    )
  })

  test('a failed user path that names a file is quoted, so its follow-up passes', () => {
    const { cwd, boardPath, board } = setup()
    const of = board().tickets.get('r1/01')!
    const text = 'Scenario: open a note\nGiven a project with the file notes/a.md\nWhen I open /notes/a.md\nThen I see it'
    const [filed] = fileFollowUps(map(), cwd, {
      run: 'r1',
      of,
      steps: [{ id: '01.1', ticket: 'r1/01', text }],
      cites: ['a'],
      checks: ['make test'],
      touches: ['x'],
      boardPath,
    })
    const id = filed!
    expect(board().tickets.get(id)).toMatchObject({ column: 'ready' })
    const ticket = parseTicket('02.md', readFileSync(join(cwd, board().tickets.get(id)!.file), 'utf8'))!
    expect(parseSteps(ticket.whatToBuild)).toEqual([text])
  })

  test('steps too long for one ticket go into more, each under the size limit and ready (#build-followup-file)', () => {
    const { cwd, boardPath, board } = setup()
    const of = board().tickets.get('r1/01')!
    const steps = [1, 2, 3].map((n) => ({
      id: `01.${n}`,
      ticket: 'r1/01',
      text: `Scenario: step ${n}\nGiven a list\nWhen I add ${'an item and '.repeat(MAX_TICKET_CHARS / 24)}one\nThen I see it`,
    }))
    const ids = fileFollowUps(map(), cwd, { run: 'r1', of, steps, cites: ['a'], checks: ['make test'], touches: ['x'], boardPath })
    expect(ids.length).toBeGreaterThan(1)
    const tickets = ids.map((id) => board().tickets.get(id)!)
    expect(tickets.map((t) => [t.column, t.followUpOf])).toEqual(ids.map(() => ['ready', 'r1/01']))
    // Every step is in one ticket, in order.
    expect(tickets.flatMap((t) => t.steps)).toEqual(['01.1', '01.2', '01.3'])
    for (const t of tickets) expect(readFileSync(join(cwd, t.file), 'utf8').length).toBeLessThanOrEqual(MAX_TICKET_CHARS)
  })

  test('the red-check follow-up quotes the error before each red test, not the passing tests at the end (#build-merge-red)', () => {
    const { cwd, boardPath, ticket, board } = setup()
    const output = [
      ...Array.from({ length: 40 }, (_, i) => `(pass) early test ${i}`),
      'error: expect(received).toBe(expected)',
      '\x1b[32mExpected: 2\x1b[0m',
      '\x1b[31m(fail)\x1b[0m the board shows a removed card',
      ...Array.from({ length: 200 }, (_, i) => `(pass) later test ${i} with a long enough name to fill the tail`),
    ].join('\n')
    const failed = [{ cmd: 'make test', tail: output.slice(-500), output }]
    const id = fileRedCheckFollowUp(cwd, { g: map(), of: 'r1/01', run: 'r1', failed, ticket, boardPath })!
    const text = readFileSync(join(cwd, board().tickets.get(id)!.file), 'utf8')
    expect(text).toContain('Expected: 2\n(fail) the board shows a removed card')
    expect(text).not.toContain('later test')
  })

  test('long check output keeps only its end, so the red-check follow-up stays under the size limit', () => {
    const { cwd, boardPath, ticket, board } = setup()
    const failed = ['make test', 'make lint'].map((cmd) => ({ cmd, tail: `${'x'.repeat(4000)}\nthe last line of ${cmd}` }))
    const id = fileRedCheckFollowUp(cwd, { g: map(), of: 'r1/01', run: 'r1', failed, ticket, boardPath })!
    const text = readFileSync(join(cwd, board().tickets.get(id)!.file), 'utf8')
    expect(text.length).toBeLessThanOrEqual(MAX_TICKET_CHARS)
    expect(text).toContain('the last line of make test')
    expect(text).toContain('the last line of make lint')
    expect(checkTicketFile('02.md', text).checks.every((c) => c.ok)).toBe(true)
  })
})
