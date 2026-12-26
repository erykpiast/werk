import { describe, expect, test } from 'bun:test'
import { foldBoard } from './board.ts'
import type { BoardEvent, BoardEventMap } from './board.ts'
import { holdsMerges, monitorLines, RED_MAIN, redMain, slowKey, slowTicket, watch } from './run-monitor.ts'
import type { CheckRecord } from './run-monitor.ts'
import { checkTicketFile } from './ticket.ts'
import { FLAKY, FLAKY_LIST } from './flaky-ticket.ts'
import type { Flake } from './flaky-ticket.ts'

const LIMIT = 300_000
const TEST = 'make test'
const SLOW = slowKey(TEST)

/** A board log that grows one event at a time. */
function log() {
  const events: BoardEvent[] = []
  let commit = 0
  /** A time after the last event and before the next one. */
  const now = () => new Date(Date.UTC(2026, 9, 1, 10, 0, events.length) - 500).toISOString()
  const add = <T extends keyof BoardEventMap>(type: T, payload: BoardEventMap[T]) => {
    const at = new Date(Date.UTC(2026, 9, 1, 10, 0, events.length)).toISOString()
    events.push({ seq: events.length + 1, at, actor: 'agent', type, payload } as BoardEvent)
  }
  const plan = (id: string, extra: { monitor?: string; redMain?: true; flaky?: string[] } = {}) =>
    add('ticket.planned', { id, run: 'r1', file: `.werk/tickets/${id}.md`, title: `Title of ${id}`, blockedBy: [], ...extra })
  const move = (id: string, ...to: Array<'ready' | 'building' | 'merging' | 'done'>) => {
    for (const column of to) add('ticket.moved', { id, to: column })
  }
  /** A green merge of the ticket, which is then done. */
  const merge = (id: string) => {
    const c = `c${++commit}`
    add('ticket.merge', { id, green: true, commit: c })
    move(id, 'building', 'merging', 'done')
    return c
  }
  const park = (id: string) => add('ticket.moved', { id, to: 'blocked', reason: 'stuck: its cap', check: 'stuck' })
  /** A full run on the last merge. `ms`: a green time of `make test`, or the checks. */
  const full = (
    ms: number | NonNullable<BoardEventMap['run.full-suite']['checks']>,
    o: { failed?: string[]; at?: string; error?: string } = {},
  ) =>
    add('run.full-suite', {
      run: 'r1',
      ticket: 'r1/01',
      commit: o.at ?? `c${commit}`,
      ms: 1,
      failed: o.failed ?? [],
      checks: typeof ms === 'number' ? [{ cmd: TEST, ms, ok: true }] : ms,
      ...(o.error ? { error: o.error } : {}),
    })
  const told = (key: string) => add('run.monitor', { run: 'r1', key, text: `told ${key}` })
  const tickets = () => [...foldBoard(events).tickets.values()]
  const look = (checks: CheckRecord[] = []) => watch({ events, tickets: tickets(), checks, run: 'r1', limitMs: LIMIT })
  const red = (failed: Array<{ cmd: string; limit?: true }> = [{ cmd: TEST }], covered = ['r1/01']) =>
    redMain({ events, tickets: tickets(), run: 'r1', limitMs: LIMIT, commit: `c${commit}`, failed, covered })
  return { events, add, plan, move, merge, park, full, told, tickets, look, red, now }
}

/** A run with one merged ticket. */
function started() {
  const l = log()
  l.plan('r1/01')
  l.merge('r1/01')
  return l
}

const times = (l: ReturnType<typeof log>, ...ms: number[]) => {
  for (const t of ms) l.full(t)
}
const keys = (actions: ReturnType<typeof watch>) => actions.map((a) => `${a.act} ${a.key}`)

describe('a slow check (#build-run-monitor)', () => {
  test('a ticket is filed when the median of the last five green runs is over 40% of the limit', () => {
    const l = started()
    times(l, 130_000, 130_000, 130_000, 130_000)
    // Four measurements say too little.
    expect(l.look()).toEqual([])
    l.full([{ cmd: TEST, ms: 133_000, ok: true, slow: ['a.test.ts > slow 9000 ms'] }])
    expect(l.look()).toEqual([
      {
        act: 'file',
        key: SLOW,
        cmd: TEST,
        medianMs: 130_000,
        times: [130_000, 130_000, 130_000, 130_000, 133_000],
        slow: ['a.test.ts > slow 9000 ms'],
      },
    ])
  })

  test('at the line or under it nothing happens, and one slow run among fast ones is no signal', () => {
    const l = started()
    times(l, 120_000, 120_000, 120_000, 120_000, 120_000)
    expect(l.look()).toEqual([])
    times(l, 250_000, 100_000, 100_000)
    expect(l.look()).toEqual([])
  })

  test('a red time, a static check and a run that did not judge the line are no measurement', () => {
    const l = started()
    for (let i = 0; i < 5; i++) {
      l.full([
        { cmd: TEST, ms: 200_000, ok: false },
        { cmd: 'make lint', ms: 200_000, ok: true },
      ])
      l.full(200_000, { error: 'no tree' })
    }
    expect(l.look()).toEqual([])
  })

  test('one open ticket for a check: new times go into it while it waits to start', () => {
    const l = started()
    times(l, 130_000, 130_000, 130_000, 130_000, 130_000)
    l.plan('r1/02', { monitor: SLOW })
    expect(l.look()).toMatchObject([{ act: 'evidence', ticket: 'r1/02', key: SLOW }])
    l.move('r1/02', 'building')
    expect(l.look()).toEqual([])
  })

  test('after its merge the monitor needs five new measurements', () => {
    const l = started()
    times(l, 200_000, 200_000, 200_000, 200_000, 200_000)
    l.plan('r1/02', { monitor: SLOW })
    l.merge('r1/02')
    times(l, 200_000, 200_000, 200_000, 200_000)
    expect(l.look()).toEqual([])
    l.full(200_000)
    expect(keys(l.look())).toEqual([`file ${SLOW}`])
  })

  test('a full run that took an older commit, and ended after the merge, is not a new measurement', () => {
    const l = started()
    times(l, 200_000, 200_000, 200_000, 200_000, 200_000)
    l.plan('r1/02', { monitor: SLOW })
    l.merge('r1/02')
    times(l, 200_000, 200_000, 200_000, 200_000)
    l.full(200_000, { at: 'c1' })
    expect(l.look()).toEqual([])
  })

  test('two merged tickets in a row with no effect stop the monitor for the check, and it says so once', () => {
    const l = started()
    times(l, 200_000, 200_000, 200_000, 200_000, 200_000)
    for (const id of ['r1/02', 'r1/03']) {
      l.plan(id, { monitor: SLOW })
      l.merge(id)
      times(l, 200_000, 200_000, 200_000, 200_000, 200_000)
    }
    expect(keys(l.look())).toEqual([`tell ${SLOW}:no-effect`])
    l.told(`${SLOW}:no-effect`)
    expect(l.look()).toEqual([])
  })

  test('at most three tickets for a check in a run, also when each one helped', () => {
    const l = started()
    for (const id of ['r1/02', 'r1/03', 'r1/04']) {
      times(l, 200_000, 200_000, 200_000, 200_000, 200_000)
      l.plan(id, { monitor: SLOW })
      l.merge(id)
      // It brought the time under the line, and the suite grew again later.
      times(l, 90_000, 90_000, 90_000, 90_000, 90_000)
    }
    expect(l.look()).toEqual([])
    times(l, 200_000, 200_000, 200_000)
    expect(keys(l.look())).toEqual([`tell ${SLOW}:cap`])
  })

  test('a parked ticket closes its problem, and the monitor says so', () => {
    const l = started()
    times(l, 200_000, 200_000, 200_000, 200_000, 200_000)
    l.plan('r1/02', { monitor: SLOW })
    l.park('r1/02')
    expect(keys(l.look())).toEqual([`tell ${SLOW}:parked`])
  })

  test('the tickets and full runs of another run do not count', () => {
    const l = started()
    times(l, 200_000, 200_000, 200_000, 200_000, 200_000)
    expect(watch({ events: l.events, tickets: l.tickets(), checks: [], run: 'r2', limitMs: LIMIT })).toEqual([])
  })
})

describe('what an agent judged (#build-run-monitor)', () => {
  test("a problem that no ticket can fix gives no more findings in the run, and a killed check is then the red line's", () => {
    const l = started()
    times(l, 133_000, 133_000, 133_000, 133_000, 133_000)
    expect(l.red([{ cmd: TEST, limit: true }])).toEqual({ act: 'none' })
    l.add('run.judged', { run: 'r1', key: SLOW, why: 'the machine was busy', closed: true })
    expect(l.look()).toEqual([])
    expect(l.red([{ cmd: TEST, limit: true }])).toEqual({ act: 'file', cmds: [TEST] })
  })

  test('a verdict of another run closes nothing, and a filed one closes nothing', () => {
    const l = started()
    times(l, 133_000, 133_000, 133_000, 133_000, 133_000)
    l.add('run.judged', { run: 'r2', key: SLOW, why: 'other', closed: true })
    l.add('run.judged', { run: 'r1', key: SLOW, why: 'real', ticket: 'r1/02' })
    expect(keys(l.look())).toEqual([`file ${SLOW}`])
  })

  test('a skipped flaky test stays skipped, also after it is flaky again', () => {
    const l = started()
    const flake = (tests: string[]): Flake => ({ ticket: 'r1/01', at: l.now(), cmds: [TEST], tests })
    l.add('run.judged', { run: 'r1', key: FLAKY, why: 'network', skipped: ['net > fetches'] })
    const look = (flakes: Flake[]) => watch({ events: l.events, tickets: l.tickets(), checks: [], flakes, run: 'r1', limitMs: LIMIT })
    expect(look([flake(['net > fetches'])])).toEqual([])
    expect(look([flake(['net > fetches', 'sum > adds'])])).toMatchObject([{ act: 'file', tests: ['sum > adds'] }])
  })
})

describe('a hang and a process left behind (#build-run-monitor)', () => {
  const kill = (o: Partial<CheckRecord> = {}): CheckRecord => ({ cmd: TEST, ticket: 'r1/02', limit: true, ...o })

  test('a kill at the limit of a check that is fast on the main line is a hang, told once', () => {
    const l = started()
    l.full(50_000)
    const [a, ...more] = l.look([kill(), kill({ ticket: 'r1/03' })])
    expect(more).toEqual([])
    expect(a).toEqual({
      act: 'tell',
      key: `hang:${TEST}`,
      text: '`make test` hung in r1/02: werk killed it at its limit, and it takes 50 s on the main line.',
    })
    l.told(`hang:${TEST}`)
    expect(l.look([kill()])).toEqual([])
  })

  test('a kill of a slow check, or of a check never measured, is not called a hang', () => {
    const l = started()
    expect(l.look([kill()])).toEqual([])
    l.full(200_000)
    expect(l.look([kill()])).toEqual([])
  })

  test('a kill for silence is a hang whatever the times say', () => {
    const l = started()
    expect(l.look([kill({ silent: true })])).toMatchObject([{ act: 'tell', key: `hang:${TEST}` }])
  })

  test('a check that left processes behind is told, from a pass, a merge or a full run', () => {
    const l = started()
    l.full([{ cmd: 'make e2e', ms: 1000, ok: true, left: 2 }])
    expect(l.look([{ cmd: TEST, ticket: 'r1/02', left: 1 }])).toEqual([
      { act: 'tell', key: `left:${TEST}`, text: '`make test` left 1 process(es) behind in r1/02. werk stopped them.' },
      { act: 'tell', key: 'left:make e2e', text: '`make e2e` left 2 process(es) behind in r1/01. werk stopped them.' },
    ])
  })
})

describe('a red main line (#build-run-monitor)', () => {
  /** The first merge is red on the main line. */
  function redLine() {
    const l = started()
    l.full([], { failed: [TEST] })
    return l
  }
  const repair = (l: ReturnType<typeof log>, id: string) => {
    l.plan(id, { redMain: true, monitor: RED_MAIN })
  }

  test('a repair ticket with no key, from an older board, counts as the open one', () => {
    const l = redLine()
    l.plan('r1/02', { redMain: true })
    expect(l.red()).toEqual({ act: 'evidence', ticket: 'r1/02', cmds: [TEST] })
  })

  test('a red full run files one ticket, and another red run adds to it while it waits', () => {
    const l = redLine()
    expect(l.red()).toEqual({ act: 'file', cmds: [TEST] })
    repair(l, 'r1/02')
    expect(l.red()).toEqual({ act: 'evidence', ticket: 'r1/02', cmds: [TEST] })
    l.move('r1/02', 'building')
    expect(l.red()).toEqual({ act: 'none' })
  })

  test('two repairs in a row that leave the line red stop it; a green run starts the count again', () => {
    const l = redLine()
    for (const id of ['r1/02', 'r1/03']) {
      repair(l, id)
      l.merge(id)
      l.full([], { failed: [TEST] })
    }
    expect(l.red([{ cmd: TEST }], ['r1/03'])).toMatchObject({ act: 'tell', key: 'red-main:no-effect' })
    l.full(1000)
    expect(l.red()).toEqual({ act: 'file', cmds: [TEST] })
    repair(l, 'r1/04')
    l.merge('r1/04')
    l.full([], { failed: [TEST] })
    expect(l.red([{ cmd: TEST }], ['r1/04'])).toMatchObject({ act: 'tell', key: 'red-main:cap' })
  })

  test('a parked repair closes the problem', () => {
    const l = redLine()
    repair(l, 'r1/02')
    l.park('r1/02')
    expect(l.red()).toMatchObject({ act: 'tell', key: 'red-main:parked' })
    expect(keys(l.look())).toEqual(['tell red-main:parked'])
  })

  test('the ticket of another problem gets no repair ticket from its own merge, so no chain starts', () => {
    const l = started()
    l.plan('r1/02', { monitor: SLOW })
    l.merge('r1/02')
    l.full([], { failed: [TEST] })
    expect(l.red([{ cmd: TEST }], ['r1/02'])).toMatchObject({ act: 'tell', key: 'red-main:chain:c2' })
    // Another ticket merged with it, so the red may be that one's.
    expect(l.red([{ cmd: TEST }], ['r1/02', 'r1/01'])).toEqual({ act: 'file', cmds: [TEST] })
  })

  test('a killed check whose check is slow goes to the slow-check ticket, not to a second one', () => {
    const l = started()
    times(l, 200_000, 200_000, 200_000, 200_000, 200_000)
    l.full([{ cmd: TEST, ms: LIMIT, ok: false, limit: true }], { failed: [TEST] })
    expect(l.red([{ cmd: TEST, limit: true }])).toEqual({ act: 'none' })
    expect(keys(l.look())).toEqual([`file ${SLOW}`])
    l.plan('r1/02', { monitor: SLOW })
    l.move('r1/02', 'building')
    // The slow ticket is open, so the kill is its problem still; a plain red test is not.
    expect(l.red([{ cmd: TEST, limit: true }])).toEqual({ act: 'none' })
    expect(l.red([{ cmd: TEST, limit: true }, { cmd: 'make e2e' }])).toEqual({ act: 'file', cmds: ['make e2e'] })
    expect(l.red([{ cmd: TEST }])).toEqual({ act: 'file', cmds: [TEST] })
  })

  test('a killed check that is fast on the main line is a red main line, and a hang is told too', () => {
    const l = started()
    l.full(50_000)
    l.full([{ cmd: TEST, ms: LIMIT, ok: false, limit: true }], { failed: [TEST] })
    expect(l.red([{ cmd: TEST, limit: true }])).toEqual({ act: 'file', cmds: [TEST] })
    expect(keys(l.look())).toEqual([`tell hang:${TEST}`])
  })
})

describe('flaky tests (#build-flaky-ticket)', () => {
  /** A run with one merged ticket, and the flaky checks of its passes so far. */
  function flaky() {
    const l = started()
    const flakes: Flake[] = []
    const saw = (tests: string[], ticket = 'r1/01', cmd = TEST) => flakes.push({ ticket, at: l.now(), cmds: [cmd], tests })
    const look = (onMain: (t: string) => boolean = () => false) =>
      watch({ events: l.events, tickets: l.tickets(), checks: [], flakes, onMain, run: 'r1', limitMs: LIMIT })
    /** Do what the monitor asked: file the ticket, or give the waiting one its list. */
    const file = (id: string) => {
      const a = look().find((x) => 'tests' in x)
      if (!a || !('tests' in a)) throw new Error(`no ticket to file: ${JSON.stringify(look())}`)
      if (a.act === 'file') l.plan(id, { monitor: FLAKY, flaky: a.tests })
      else l.add('ticket.revised', { id: a.ticket, title: 't', blockedBy: [], flaky: a.tests })
      return a
    }
    return { ...l, saw, look, file }
  }

  test('the first flaky test files a ticket, which follows the ticket that saw it', () => {
    const l = flaky()
    expect(l.look()).toEqual([])
    l.saw(['s > a', 's > b'])
    expect(l.look()).toEqual([{ act: 'file', key: FLAKY, tests: ['s > a', 's > b'], cmds: [TEST], of: 'r1/01' }])
  })

  test('one open ticket: a new test goes into it while it waits, and waits for the next one while it builds', () => {
    const l = flaky()
    l.saw(['a'])
    l.file('r1/02')
    l.saw(['a'])
    expect(l.look()).toEqual([])
    l.saw(['b'], 'r1/01', 'make e2e')
    expect(l.file('r1/02')).toEqual({
      act: 'evidence',
      ticket: 'r1/02',
      key: FLAKY,
      tests: ['a', 'b'],
      cmds: [TEST, 'make e2e'],
      of: 'r1/01',
    })
    expect(l.look()).toEqual([])
    l.move('r1/02', 'building')
    l.saw(['c'])
    expect(l.look()).toEqual([])
    l.merge('r1/02')
    expect(l.look()).toMatchObject([{ act: 'file', tests: ['c'] }])
  })

  test('after a merge only a test that is flaky again comes back, and two tickets with no effect end it', () => {
    const l = flaky()
    l.saw(['a'])
    l.file('r1/02')
    l.merge('r1/02')
    expect(l.look()).toEqual([])
    l.saw(['a'])
    expect(l.file('r1/03')).toMatchObject({ act: 'file', tests: ['a'] })
    l.merge('r1/03')
    l.saw(['a'])
    expect(l.look()).toMatchObject([{ act: 'tell', key: `${FLAKY}:no-effect` }])
    l.told(`${FLAKY}:no-effect`)
    expect(l.look()).toEqual([])
  })

  test('at most three flaky-test tickets in a run', () => {
    const l = flaky()
    for (const [i, id] of ['r1/02', 'r1/03', 'r1/04'].entries()) {
      l.saw([`test ${i}`])
      l.file(id)
      l.merge(id)
    }
    l.saw(['test 9'])
    expect(l.look()).toMatchObject([{ act: 'tell', key: `${FLAKY}:cap` }])
  })

  test('a ticket lists a limited number of tests, and the rest wait for the next one', () => {
    const l = flaky()
    const names = Array.from({ length: FLAKY_LIST + 3 }, (_, i) => `test ${i}`)
    l.saw(names)
    expect(l.file('r1/02')).toMatchObject({ tests: names.slice(0, FLAKY_LIST) })
    expect(l.look()).toEqual([])
    l.merge('r1/02')
    expect(l.look()).toMatchObject([{ act: 'file', tests: names.slice(FLAKY_LIST) }])
  })

  test('a parked ticket closes the problem', () => {
    const l = flaky()
    l.saw(['a'])
    l.plan('r1/02', { monitor: FLAKY, flaky: ['a'] })
    l.park('r1/02')
    l.saw(['b'])
    expect(keys(l.look())).toEqual([`tell ${FLAKY}:parked`])
  })

  test('a test of a ticket that did not merge waits until the main line holds it', () => {
    const l = flaky()
    l.plan('r1/02')
    l.saw(['a new test'], 'r1/02')
    expect(l.look()).toEqual([])
    expect(l.look((t) => t === 'a new test')).toMatchObject([{ act: 'file', of: 'r1/02' }])
    l.merge('r1/02')
    expect(l.look()).toMatchObject([{ act: 'file', tests: ['a new test'] }])
  })

  test('a flaky test in a pass of a ticket of the monitor files nothing', () => {
    const l = flaky()
    l.plan('r1/02', { monitor: SLOW })
    l.saw(['a'], 'r1/02')
    expect(l.look(() => true)).toEqual([])
  })

  test('a check that names no test is told once, and gets no ticket', () => {
    const l = flaky()
    l.saw([], 'r1/01', 'make lint')
    l.saw([], 'r1/01', 'make lint')
    expect(keys(l.look())).toEqual(['tell flaky-unnamed:make lint'])
  })

  test('a full run that was green on its rerun shows its flaky tests', () => {
    const l = flaky()
    l.full([{ cmd: TEST, ms: 1000, ok: true, flaky: ['a'] }])
    expect(l.look()).toEqual([{ act: 'file', key: FLAKY, tests: ['a'], cmds: [TEST], of: 'r1/01' }])
  })

  test('a red check at a merge is flaky when the full run on that commit is green, and not when it is red', () => {
    const red = (failed: string[]) => {
      const l = flaky()
      l.plan('r1/02')
      l.add('ticket.merge', { id: 'r1/02', green: true, commit: 'c9', failedChecks: [TEST], red: [{ cmd: TEST, tests: ['a'] }] })
      l.full(1000, { at: 'c9', failed })
      return l.look()
    }
    expect(red([])).toMatchObject([{ act: 'file', tests: ['a'], of: 'r1/02' }])
    expect(red([TEST])).toEqual([])
  })

  test('a full run that took an older commit and ended after the repair is not a new sighting', () => {
    const l = flaky()
    l.saw(['a'])
    l.file('r1/02')
    const old = 'c1'
    l.merge('r1/02')
    l.full([{ cmd: TEST, ms: 1000, ok: true, flaky: ['a'] }], { at: old })
    expect(l.look()).toEqual([])
    l.full([{ cmd: TEST, ms: 1000, ok: true, flaky: ['a'] }])
    expect(l.look()).toMatchObject([{ act: 'file', tests: ['a'] }])
  })
})

describe('merges wait while a repair of a red main line goes on (#build-run-monitor)', () => {
  const none = () => false

  test('a repair that builds, merges or may start holds them; a parked or done one does not', () => {
    const l = started()
    expect(holdsMerges(l.tickets(), none, true)).toBe(false)
    l.plan('r1/02', { redMain: true, monitor: RED_MAIN })
    expect(holdsMerges(l.tickets(), none, true)).toBe(true)
    // A run that starts no more builds cannot repair, so it must not hold the merges for ever.
    expect(holdsMerges(l.tickets(), none, false)).toBe(false)
    expect(holdsMerges(l.tickets(), (id) => id === 'r1/02', false)).toBe(true)
    l.move('r1/02', 'building', 'merging')
    expect(holdsMerges(l.tickets(), none, false)).toBe(true)
    l.move('r1/02', 'done')
    expect(holdsMerges(l.tickets(), none, true)).toBe(false)
    l.plan('r1/03', { redMain: true, monitor: RED_MAIN })
    l.park('r1/03')
    expect(holdsMerges(l.tickets(), none, true)).toBe(false)
  })
})

describe('the digest lines of the monitor (#build-run-monitor)', () => {
  test('the tickets it filed and what it told, and nothing when it did neither', () => {
    const l = started()
    expect(monitorLines(l.events, 'r1')).toEqual([])
    l.plan('r1/02', { monitor: SLOW })
    l.told(`left:${TEST}`)
    expect(monitorLines(l.events, 'r1')).toEqual([
      '## Run monitor',
      '',
      '- filed r1/02 for `slow-check:make test`: Title of r1/02',
      `- told left:${TEST}`,
      '',
    ])
    expect(monitorLines(l.events, 'r2')).toEqual([])
  })
})

describe('the ticket for a slow check (#build-run-monitor)', () => {
  const found = { key: SLOW, cmd: TEST, medianMs: 133_000, times: [130_000, 133_000, 140_000], limitMs: LIMIT, checks: [TEST, 'make lint'] }

  test('it names the times, the line and the slow tests, and passes the ticket checks', () => {
    const slow = Array.from({ length: 20 }, (_, i) => `test ${i} ${'x'.repeat(300)}`)
    const t = slowTicket({ ...found, slow })
    expect(t.title).toBe('Make `make test` take less than 120 s on the main line')
    expect(t.text).toContain('takes a median of 133 s')
    expect(t.text).toContain('(130, 133, 140 s)')
    expect(t.text).toContain('test 11 ')
    expect(t.text).not.toContain('test 12 ')
    expect(t.text).toContain('- `make test`\n- `make lint`')
    expect(checkTicketFile('05.md', t.text).checks.filter((c) => !c.ok)).toEqual([])
  })

  test('with no slow test it has no empty block', () => {
    expect(slowTicket({ ...found, slow: [] }).text).not.toContain('Slow tests')
  })
})
