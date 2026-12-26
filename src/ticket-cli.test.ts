// `werk ticket <subverb>`: the agent's side of the board (#agents-cli-tickets). Most tests call
// ticketCommand on a scratch board; the exit-code tests run the real command line.
import { describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { appendBoard, foldBoard, readBoard } from './board.ts'
import { fold } from './fold.ts'
import { ticketCommand, ticketUsage } from './ticket-cli.ts'
import { findTicketSubverb, loadTicketSubverbs, registerTicketSubverb } from './ticket-subverbs.ts'
import { citePrints } from './ticket-watch.ts'
import { cli, scratchDir } from './test/harness.ts'
import { SPEC } from './testing/samples.ts'

await loadTicketSubverbs()

/** Walk a ticket from ready along allowed moves (#pipe-ticket-moves): building, merging, done. */
function walk(board: string, id: string, to: 'building' | 'merging' | 'done') {
  const path = ['building', 'merging', 'done'] as const
  for (const c of path.slice(0, path.indexOf(to) + 1)) appendBoard('ticket.moved', { id, to: c }, { path: board })
}

/** A scratch board with run r (01, 02 blocked by 01, 03) and run s (01). */
function scratch() {
  const dir = scratchDir('werk-ticket-cli-')
  const board = join(dir, '.werk', 'board.jsonl')
  const tickets = join(dir, '.werk', 'tickets')
  mkdirSync(join(tickets, 'r'), { recursive: true })
  const plan = (id: string, run: string, blockedBy: string[] = []) =>
    appendBoard('ticket.planned', { id, run, file: `${id}.md`, title: `T ${id}`, blockedBy }, { path: board })
  plan('r/01', 'r')
  plan('r/02', 'r', ['r/01'])
  plan('r/03', 'r')
  plan('s/01', 's')
  const run = (positional: string[], flags: Record<string, string | true> = {}) =>
    ticketCommand(positional, flags, 'agent', { board, tickets })
  const fold = () => foldBoard(readBoard(board))
  const raw = () => (existsSync(board) ? readFileSync(board, 'utf8') : '')
  return { dir, board, tickets, run, fold, raw }
}

describe('list', () => {
  test('every column with its count, archived ones in their own section, --run filters', () => {
    const s = scratch()
    appendBoard('ticket.archived', { id: 'r/03', reason: 'not needed' }, { path: s.board })
    const out = s.run(['list'])
    expect(out.filter((l) => !l.startsWith('  '))).toEqual([
      'blocked (1)',
      'ready (2)',
      'building (0)',
      'merging (0)',
      'done (0)',
      'archived (1)',
    ])
    expect(out[out.indexOf('ready (2)') + 1]).toContain('r/01')
    expect(out.at(-1)).toContain('r/03')
    expect(out.at(-1)).toContain('[archived]')
    expect(out.join('\n')).toContain('s/01')

    const only = s.run(['list'], { run: 's' })
    expect(only.filter((l) => !l.startsWith('  '))).toEqual(['blocked (0)', 'ready (1)', 'building (0)', 'merging (0)', 'done (0)'])
    expect(only.join('\n')).not.toContain('r/0')
  })

  test('a missing board.jsonl reads as an empty board', () => {
    const dir = scratchDir('werk-ticket-cli-')
    const board = join(dir, 'none', 'board.jsonl')
    expect(ticketCommand(['list'], {}, 'agent', { board, tickets: join(dir, 't') })).toEqual([
      'blocked (0)',
      'ready (0)',
      'building (0)',
      'merging (0)',
      'done (0)',
    ])
    expect(existsSync(board)).toBe(false)
  })

  test('reports each board log line that the fold set aside, with its line number and why (#pipe-ticket-moves)', () => {
    const s = scratch()
    appendBoard('ticket.moved', { id: 'r/03', to: 'done' }, { path: s.board })
    appendBoard('ticket.moved', { id: 's/01', to: 'merging' }, { path: s.board })
    const out = s.run(['list'])
    expect(out.slice(-3)).toEqual([
      'set aside (2)',
      '  board line 5: ticket.moved r/03: ready → done is a move no card names',
      '  board line 6: ticket.moved s/01: ready → merging is a move no card names',
    ])
    expect(s.run(['list'], { run: 's' }).slice(-2)).toEqual([
      'set aside (1)',
      '  board line 6: ticket.moved s/01: ready → merging is a move no card names',
    ])
  })
})

describe('move', () => {
  test('moves between blocked and ready with the trimmed reason, as the given actor', () => {
    const s = scratch()
    expect(s.run(['move', 'r/03', 'blocked'], { reason: '  waits on the schema  ' })).toEqual(['r/03 is in blocked'])
    const e = readBoard(s.board).at(-1)!
    expect([e.type, e.actor]).toEqual(['ticket.moved', 'agent'])
    expect(e.payload).toEqual({ id: 'r/03', to: 'blocked', reason: 'waits on the schema' })
    expect(s.fold().tickets.get('r/03')!.column).toBe('blocked')
  })

  test('refuses a missing or blank reason, another column, and a move out of building', () => {
    const s = scratch()
    const before = s.raw()
    expect(() => s.run(['move', 'r/03', 'blocked'])).toThrow('needs --reason')
    expect(() => s.run(['move', 'r/03', 'blocked'], { reason: '   ' })).toThrow('needs --reason')
    expect(() => s.run(['move', 'r/03', 'blocked'], { reason: true })).toThrow('needs --reason')
    expect(() => s.run(['move', 'r/03', 'building'], { reason: 'x' })).toThrow('takes blocked or ready')
    expect(() => s.run(['move', 'r/03', 'ready'], { reason: 'x' })).toThrow('already in ready')
    appendBoard('ticket.moved', { id: 'r/01', to: 'building' }, { path: s.board })
    const mid = s.raw()
    expect(() => s.run(['move', 'r/01', 'ready'], { reason: 'x' })).toThrow('only the merge loop moves it')
    expect(s.raw()).toBe(mid)
    expect(mid.startsWith(before)).toBe(true)
  })
})

describe('archive and restore', () => {
  test('archive takes a ready or blocked ticket, and restore puts it back; each records its reason with the actor', () => {
    const s = scratch()
    expect(s.run(['archive', 'r/02'], { reason: ' the spec dropped it ' })).toEqual(['r/02 archived from blocked'])
    expect(readBoard(s.board).at(-1)).toMatchObject({
      type: 'ticket.archived',
      actor: 'agent',
      payload: { id: 'r/02', reason: 'the spec dropped it' },
    })
    expect(s.fold().tickets.get('r/02')).toMatchObject({ archived: true, reason: 'the spec dropped it' })
    expect(s.run(['restore', 'r/02'], { reason: 'the spec needs it again' })).toEqual(['r/02 is in blocked'])
    expect(readBoard(s.board).at(-1)).toMatchObject({
      type: 'ticket.restored',
      actor: 'agent',
      payload: { id: 'r/02', reason: 'the spec needs it again' },
    })
    expect(s.fold().tickets.get('r/02')!.archived).toBe(false)
  })

  test('an archive or a restore with no reason, or a blank one, is refused and writes nothing', () => {
    const s = scratch()
    appendBoard('ticket.archived', { id: 'r/03', reason: 'x' }, { path: s.board })
    const before = s.raw()
    for (const reason of [undefined, '  ', true] as const) {
      const flags: Record<string, string | true> = reason === undefined ? {} : { reason }
      expect(() => s.run(['archive', 'r/01'], flags)).toThrow('ticket archive needs --reason')
      expect(() => s.run(['restore', 'r/03'], flags)).toThrow('ticket restore needs --reason')
    }
    expect(s.raw()).toBe(before)
  })

  test('archive takes a building ticket too, and it stays in building, archived (#ui-board-control)', () => {
    const s = scratch()
    walk(s.board, 'r/01', 'building')
    expect(s.run(['archive', 'r/01'], { reason: 'end the build' })).toEqual(['r/01 archived from building'])
    expect(s.fold().tickets.get('r/01')).toMatchObject({ archived: true, column: 'building' })
  })

  test('archive refuses merging, done, and an already archived ticket', () => {
    const s = scratch()
    walk(s.board, 'r/03', 'merging')
    walk(s.board, 's/01', 'done')
    appendBoard('ticket.archived', { id: 'r/02' }, { path: s.board })
    const before = s.raw()
    expect(() => s.run(['archive', 'r/03'], { reason: 'x' })).toThrow('r/03 is in merging')
    expect(() => s.run(['archive', 's/01'], { reason: 'x' })).toThrow('s/01 is in done')
    expect(() => s.run(['archive', 'r/02'], { reason: 'x' })).toThrow('already archived')
    expect(s.raw()).toBe(before)
  })

  test('restore refuses a ticket that is not archived', () => {
    const s = scratch()
    const before = s.raw()
    expect(() => s.run(['restore', 'r/01'], { reason: 'x' })).toThrow('r/01 is not archived')
    expect(s.raw()).toBe(before)
  })
})

describe('cause (#build-dispute-builder-names-cause-last)', () => {
  test('records the named cause with its reason, the disputed grader lines, or the open question', () => {
    const s = scratch()
    expect(s.run(['cause', 'r/01', 'false-finding'], { reason: 'the card says nothing on order', lines: '#kid, other' })).toEqual([
      "r/01: the last failure's cause is false-finding",
    ])
    expect(readBoard(s.board).at(-1)).toMatchObject({
      type: 'ticket.cause',
      actor: 'agent',
      payload: { id: 'r/01', cause: 'false-finding', reason: 'the card says nothing on order', lines: ['kid', 'other'] },
    })
    s.run(['cause', 'r/01', 'spec-gap'], { reason: 'no card says it', question: 'Where does the list live?' })
    expect(readBoard(s.board).at(-1)!.payload).toEqual({
      id: 'r/01',
      cause: 'spec-gap',
      reason: 'no card says it',
      question: 'Where does the list live?',
    })
  })

  test('refuses an unknown cause, no reason, a false finding with no lines, and a spec gap with no question', () => {
    const s = scratch()
    const before = s.raw()
    expect(() => s.run(['cause', 'r/01', 'weather'], { reason: 'rain' })).toThrow('ticket cause takes one of')
    expect(() => s.run(['cause', 'r/01', 'builder-error'])).toThrow('ticket cause needs --reason')
    expect(() => s.run(['cause', 'r/01', 'false-finding'], { reason: 'x' })).toThrow('names the grader lines')
    expect(() => s.run(['cause', 'r/01', 'spec-gap'], { reason: 'x' })).toThrow('names the question')
    expect(() => s.run(['cause', 'r/99', 'builder-error'], { reason: 'x' })).toThrow('no ticket with the id "r/99"')
    expect(s.raw()).toBe(before)
  })

  test('a cause record is a hint: it changes no column and makes no pass free (#build-retry-cap)', () => {
    const s = scratch()
    const was = s.fold().tickets.get('r/01')!
    s.run(['cause', 'r/01', 'spec-gap'], { reason: 'x', question: 'q?' })
    const now = s.fold().tickets.get('r/01')!
    expect([now.column, now.passes, now.freePasses]).toEqual([was.column, was.passes, was.freePasses])
  })
})

describe('the subverbs register themselves (#build-ticket-subverbs)', () => {
  test('every board operation is a registered subverb, and the usage lists each one', () => {
    for (const name of ['list', 'move', 'archive', 'restore', 'place', 'check', 'cause']) expect(findTicketSubverb(name)).toBeDefined()
    expect(ticketUsage()).toContain('ticket check <folder> [--cards a,b] [--spec <file>]')
    expect(ticketUsage()).toContain('ticket archive <id> --reason "..."')
  })

  test('a newly registered subverb runs and joins the usage, with no shared list to change', () => {
    registerTicketSubverb({ name: 'zz-probe', summary: 'ticket zz-probe   a probe', run: ({ args }) => [`probe ${args.join(' ')}`] })
    expect(ticketCommand(['zz-probe', 'a', 'b'], {}, 'agent')).toEqual(['probe a b'])
    expect(ticketUsage()).toContain('ticket zz-probe   a probe')
  })
})

describe('place', () => {
  const card = (id: string) => ({
    seq: 1,
    at: '2026-10-01T10:00:00.000Z',
    actor: 'agent',
    type: 'node.added',
    payload: { id, kind: 'card', title: id, body: `body of ${id}`, status: 'decided', who: 'me', noBasis: true },
  })
  const body = (o: { cites?: string; blocked?: string; checks?: string; stories?: string; build?: string } = {}) =>
    `cites: ${o.cites ?? 'n'}\nblocked_by: ${o.blocked ?? ''}\nstories: ${o.stories ?? ''}\ntouches: the module\n## What to build\n\n${o.build ?? 'It.'}\n\n## Acceptance criteria\n\n- [ ] works\n\n## Checks\n${o.checks ?? ''}`
  /** The scratch board, a map with the decided card n, and a place that reads them. */
  function placing() {
    const s = scratch()
    const dir = join(s.tickets, 'n')
    mkdirSync(dir, { recursive: true })
    // The ticket watch reads the log at the end of a place, so the log holds the card too.
    const log = join(s.dir, '.werk', 'log.jsonl')
    writeFileSync(log, JSON.stringify(card('n')) + '\n')
    const g = fold([card('n')] as never)
    const place = (id = 'n') =>
      ticketCommand(['place', id], {}, 'agent', { board: s.board, tickets: s.tickets, log, cwd: s.dir, graph: () => g })
    const file = (num: string, text: string) => writeFileSync(join(dir, `${num}.md`), text)
    return { ...s, dir, file, place }
  }

  test('puts every ticket that passes its own checks on the board with the cards it cites, and names the ones that fail', () => {
    const s = placing()
    s.file('01', `title: One\n${body()}`)
    s.file('02', `title: Two\n${body({ blocked: '1' })}`)
    s.file('03', 'no title here\n')
    s.file('04', `title: Four\n${body({ checks: '\n- `bun test`\n' })}`)
    let refusal = ''
    try {
      s.place()
    } catch (e) {
      refusal = (e as Error).message
    }
    expect(refusal).toContain('placed 2 of 4 ticket(s) of n')
    expect(refusal).toContain('03.md: title: no title line')
    expect(refusal).toContain('04.md: make-targets: not a make target')
    const board = s.fold()
    expect(board.tickets.get('n/02')).toMatchObject({ title: 'Two', blockedBy: ['n/01'], column: 'blocked' })
    expect(Object.keys(board.tickets.get('n/01')!.cites!)).toEqual(['n'])
    expect(board.tickets.has('n/03')).toBe(false)
    expect(board.tickets.has('n/04')).toBe(false)
  })

  /** A place of n with the sample spec, whose stories are 1 and 2. The refusal's text. */
  const placeWithSpec = (s: ReturnType<typeof placing>) => {
    const specs = join(s.tickets, '..', 'specs')
    mkdirSync(specs, { recursive: true })
    writeFileSync(join(specs, 'n.md'), SPEC)
    try {
      s.place()
      return ''
    } catch (e) {
      return (e as Error).message
    }
  }

  test('a soft order goes to the board and into the list, and a place that changes it replans the ticket (#plan-tickets-review-order)', () => {
    const s = placing()
    const two = (after: string) => `title: Two\n${body().replace('blocked_by:', `${after}blocked_by:`)}`
    s.file('01', `title: One\n${body()}`)
    s.file('02', two('after: 01\n'))
    s.place()
    expect(s.fold().tickets.get('n/02')).toMatchObject({ column: 'ready', blockedBy: [], after: ['n/01'] })
    const list = () => ticketCommand(['list'], {}, 'agent', { board: s.board, tickets: s.tickets }).join('\n')
    expect(list()).toContain('[after n/01]')
    s.file('02', two(''))
    s.place()
    expect(s.fold().tickets.get('n/02')!.after).toBeUndefined()
    expect(list()).not.toContain('after n/01')
  })

  test('a ticket that fails its own checks is out of the set: its stories do not count, and as a blocker it dangles', () => {
    const s = placing()
    s.file('01', `title: Bad\n${body({ stories: '1', checks: '\n- `bun test`\n' })}`)
    s.file('02', `title: Add\n${body({ stories: '2', blocked: '01' })}`)
    const refusal = placeWithSpec(s)
    expect(refusal).toContain('not delivered: 1')
    expect(refusal).toContain('02.md → 1')
  })

  test('an undelivered story fails the place, but a valid ticket still goes on the board', () => {
    const s = placing()
    s.file('01', `title: List\n${body({ stories: '1' })}`)
    s.file('02', `title: Bad\n${body({ checks: '\n- `bun test`\n' })}`)
    const refusal = placeWithSpec(s)
    expect(refusal).toContain('not delivered: 2')
    expect(refusal).toContain('02.md: make-targets: not a make target')
    expect([...s.fold().tickets.keys()].filter((id) => id.startsWith('n/'))).toEqual(['n/01'])
  })

  test('checks.json records a ticket that failed its own checks too', () => {
    const s = placing()
    s.file('01', `title: List\n${body({ stories: '1, 2', build: 'Edit src/list.ts.' })}`)
    s.file('02', `title: Add\n${body()}`)
    placeWithSpec(s)
    const record = JSON.parse(readFileSync(join(s.dir, 'checks.json'), 'utf8'))
    expect(record[0].checks.find((c: { check: string }) => c.check === 'no-file-paths')).toMatchObject({
      ok: false,
      detail: expect.stringContaining('src/list.ts (line'),
    })
    expect(record[1].checks.every((c: { ok: boolean }) => c.ok)).toBe(true)
    expect([...s.fold().tickets.keys()].filter((id) => id.startsWith('n/'))).toEqual(['n/02'])
  })

  test('a failed set check blocks only the ticket it names (#plan-ticket-checks)', () => {
    const s = placing()
    s.file('01', `title: One\n${body()}`)
    s.file('02', `title: Two\n${body({ blocked: '7' })}`)
    expect(() => s.place()).toThrow('blocked_by')
    const board = s.fold()
    expect(board.tickets.get('n/02')).toMatchObject({ column: 'blocked', heldBy: 'blocked_by' })
    expect(board.tickets.get('n/01')!.column).toBe('ready')
  })

  test('placing a subtree again rewrites an open ticket and moves no ticket (#pipe-board-replan)', () => {
    const s = placing()
    s.file('01', `title: One\n${body()}`)
    s.file('02', `title: Two\n${body()}`)
    s.file('03', `title: Three\n${body()}`)
    s.place()
    appendBoard('ticket.moved', { id: 'n/01', to: 'blocked', reason: 'waits for a person' }, { path: s.board })
    appendBoard('ticket.moved', { id: 'n/02', to: 'building' }, { path: s.board })
    appendBoard('ticket.archived', { id: 'n/03' }, { path: s.board })
    s.file('01', `title: One, reworded\n${body()}`)
    s.file('02', `title: Two, reworded\n${body()}`)
    s.file('03', `title: Three, reworded\n${body()}`)
    s.file('04', `title: Four\n${body({ blocked: '1' })}`)
    s.place()
    const t = s.fold().tickets
    expect(t.get('n/01')).toMatchObject({ title: 'One, reworded', column: 'blocked', reason: 'waits for a person' })
    expect(t.get('n/02')).toMatchObject({ title: 'Two', column: 'building' })
    expect(t.get('n/03')).toMatchObject({ title: 'Three', archived: true })
    expect(t.get('n/04')).toMatchObject({ column: 'blocked', blockedBy: ['n/01'] })
  })

  test('a place that changes nothing writes no planned event', () => {
    const s = placing()
    s.file('01', `title: One\n${body()}`)
    s.place()
    const planned = () => readBoard(s.board).filter((e) => e.type === 'ticket.planned').length
    const before = planned()
    s.place()
    expect(planned()).toBe(before)
  })

  test('a built card the subtree links need not be cited, and an unbuilt one must be (#plan-scope-built)', () => {
    const s = placing()
    const events = [
      card('n'),
      card('ext'),
      { ...card('ext'), seq: 3, type: 'edge.added', payload: { from: 'n', to: 'ext', type: 'depends_on', why: 'w' } },
    ]
    const root = join(s.board, '..', '..')
    const log = join(root, '.werk', 'log.jsonl')
    writeFileSync(log, events.map((e) => JSON.stringify(e)).join('\n') + '\n')
    const g = fold(events as never)
    const place = () => ticketCommand(['place', 'n'], {}, 'agent', { board: s.board, tickets: s.tickets, log, cwd: root, graph: () => g })
    s.file('01', `title: One\n${body()}`)
    expect(place).toThrow('ext')
    // A ticket of another plan cites #ext at its current version and is done: #ext is built.
    appendBoard('ticket.planned', { id: 'x/01', run: 'x', file: 'x.md', title: 'X', blockedBy: [] }, { path: s.board })
    appendBoard('ticket.cites', { id: 'x/01', cards: citePrints(g, ['ext']) }, { path: s.board })
    walk(s.board, 'x/01', 'done')
    place()
    expect(s.fold().tickets.get('n/01')!.column).toBe('ready')
  })

  test('refuses an id that is not a card, a path, and a subtree with no ticket folder, before it writes anything', () => {
    const s = placing()
    const before = s.raw()
    expect(() => s.place('../x')).toThrow('not a subtree id')
    expect(() => s.place('nope')).toThrow('no card with the id "nope"')
    expect(() => ticketCommand(['place'], {}, 'agent', { board: s.board, tickets: s.tickets })).toThrow('needs a subtree id')
    const g = fold([card('m')] as never)
    expect(() => ticketCommand(['place', 'm'], {}, 'agent', { board: s.board, tickets: s.tickets, graph: () => g })).toThrow(
      'no ticket folder for "m"',
    )
    expect(s.raw()).toBe(before)
  })
})

describe('the command line', () => {
  /** `werk ticket ...` as its own process, on the scratch board and tickets folder. */
  const werk = (s: ReturnType<typeof scratch>, ...args: string[]) =>
    cli(['ticket', ...args], { cwd: s.dir, log: join(s.dir, '.werk', 'log.jsonl'), env: { WERK_BOARD: s.board, WERK_TICKETS: s.tickets } })

  test('an unknown verb, an unknown id, and an unknown subtree exit 1 and write nothing', () => {
    const s = scratch()
    const before = s.raw()
    const verb = werk(s, 'frobnicate')
    expect([verb.code, verb.stderr]).toEqual([1, expect.stringContaining('unknown ticket verb "frobnicate"')])
    const id = werk(s, 'archive', 'r/99')
    expect([id.code, id.stderr]).toEqual([1, expect.stringContaining('no ticket with the id "r/99"')])
    const run = werk(s, 'place', 'nope')
    expect([run.code, run.stderr]).toEqual([1, expect.stringContaining('no card with the id "nope"')])
    expect(s.raw()).toBe(before)
  })

  test('a verb that works exits 0 and prints its lines', () => {
    const s = scratch()
    const r = werk(s, 'list', '--run', 's')
    expect(r.code).toBe(0)
    expect(r.stdout).toContain('ready (1)')
  })

  test('help lists every ticket subverb under the ticket verb, and no ticket-check verb (#agents-cli-tickets)', () => {
    const dir = scratchDir('werk-ticket-help-')
    const r = cli(['help'], { cwd: dir, log: join(dir, 'log.jsonl') })
    for (const name of ['list', 'move', 'archive', 'restore', 'place', 'check', 'cause']) expect(r.stdout).toContain(`werk ticket ${name}`)
    expect(r.stdout).not.toContain('werk ticket-check')
  })
})

describe('check (#agents-cli-tickets)', () => {
  const GOOD = `title: Do the thing
cites: card-a
blocked_by:
stories: 1
touches: merge queue

## What to build

The thing works from the user's side.

## Acceptance criteria

- [ ] A person can see the thing work

## Checks

- \`make test\`
`
  function folder(files: Record<string, string>) {
    const dir = scratchDir('werk-tcheck-')
    const tickets = join(dir, 'tickets')
    mkdirSync(tickets)
    for (const [name, text] of Object.entries(files)) writeFileSync(join(tickets, name), text)
    const check = (...args: string[]) => cli(['ticket', 'check', tickets, ...args], { cwd: dir, log: join(dir, 'log.jsonl') })
    return { dir, tickets, check }
  }

  test('a good folder exits 0 with only the count line', () => {
    const r = folder({ '01.md': GOOD }).check()
    expect([r.code, r.stdout.trim()]).toEqual([0, '0 failed of 9 checks in 1 ticket file(s)'])
  })

  test('a failed ticket check prints <ticket file>: <check>: <field>: <message>, then the count, and exits 1', () => {
    const r = folder({
      '01.md': GOOD,
      '02.md': GOOD.replace('## Acceptance criteria\n\n- [ ] A person can see the thing work', '## Acceptance criteria\n'),
    }).check()
    expect(r.code).toBe(1)
    expect(r.stdout.trim().split('\n')).toEqual([
      '02.md: acceptance: Acceptance criteria: 0 acceptance criteria',
      '1 failed of 17 checks in 2 ticket file(s)',
    ])
  })

  test('a failed set check names "ticket set" as its ticket', () => {
    const f = folder({ '01.md': GOOD })
    const cards = f.check('--cards', 'card-a,card-b')
    expect([cards.code, cards.stdout.split('\n')[0]]).toEqual([1, 'ticket set: cards-cited: cites: not cited: card-b'])
    const spec = join(f.dir, 'spec.md')
    writeFileSync(spec, '## User Stories\n\n1. As a user, a\n2. As a user, b\n')
    const stories = f.check('--spec', spec)
    expect([stories.code, stories.stdout.split('\n')[0]]).toEqual([1, 'ticket set: stories: stories: not delivered: 2'])
  })

  test('a check that cannot run exits 2: no folder, a missing folder, no ticket files, a missing spec', () => {
    const f = folder({})
    const none = cli(['ticket', 'check'], { cwd: f.dir, log: join(f.dir, 'log.jsonl') })
    expect([none.code, none.stderr]).toEqual([2, expect.stringContaining('needs a folder')])
    expect(cli(['ticket', 'check', join(f.dir, 'nope')], { cwd: f.dir, log: join(f.dir, 'log.jsonl') })).toMatchObject({ code: 2 })
    expect(f.check()).toMatchObject({ code: 2, stderr: expect.stringContaining('no ticket files') })
    writeFileSync(join(f.tickets, '01.md'), GOOD)
    expect(f.check('--spec', join(f.dir, 'nope.md'))).toMatchObject({ code: 2, stderr: expect.stringContaining('no spec file') })
  })
})
