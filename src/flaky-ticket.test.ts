import { describe, expect, test } from 'bun:test'
import { flakyTicket, freshTests, noEffectRun, testsOf, testTitle } from './flaky-ticket.ts'
import type { Flake } from './flaky-ticket.ts'
import { checkTicketFile } from './ticket.ts'

const flake = (ticket: string, at: string, tests: string[], cmds = ['make test']): Flake => ({ ticket, at, cmds, tests })

describe('the flaky tests of a run (#build-flaky-ticket)', () => {
  test('each test once, in the order first seen, with its checks, its tickets and its last sighting', () => {
    const tests = testsOf([
      flake('r1/02', '3', ['b'], ['make e2e']),
      flake('r1/01', '1', ['a.ts:3:1 › a', 'b']),
      flake('r1/01', '2', ['a.ts:9:1 › a']),
    ])
    expect([...tests.values()]).toEqual([
      { name: 'a.ts › a', cmds: ['make test'], tickets: ['r1/01'], last: '2' },
      { name: 'b', cmds: ['make test', 'make e2e'], tickets: ['r1/01', 'r1/02'], last: '3' },
    ])
  })

  test('the title of a test is the part that its file holds', () => {
    expect(testTitle('the board > a ticket moves')).toBe('a ticket moves')
    expect(testTitle('[chromium] › board.spec.ts › a ticket moves')).toBe('a ticket moves')
    expect(testTitle('test_board.py::test_moves')).toBe('test_moves')
    expect(testTitle('TestMoves')).toBe('TestMoves')
  })

  test('a listed test is taken care of until it is flaky again after its ticket merged', () => {
    const listed = new Map([['r1/09', ['a', 'b']]])
    const tests = testsOf([flake('r1/01', '1', ['a', 'b', 'c']), flake('r1/01', '5', ['b'])])
    const names = (mergedAt: Array<[string, string]>) => freshTests(tests, listed, new Map(mergedAt), () => true).map((t) => t.name)
    // The ticket that lists them did not merge.
    expect(names([])).toEqual(['c'])
    expect(names([['r1/09', '3']])).toEqual(['b', 'c'])
  })

  test('a test waits until the main line holds it, or a ticket that saw it merged', () => {
    const tests = testsOf([flake('r1/01', '1', ['old']), flake('r1/02', '1', ['new'])])
    const names = (merged: string[], onMain: (n: string) => boolean) =>
      freshTests(tests, new Map(), new Map(merged.map((id) => [id, '2'])), onMain).map((t) => t.name)
    expect(names([], (n) => n === 'old')).toEqual(['old'])
    expect(names(['r1/02'], () => false)).toEqual(['new'])
  })

  test('the merged tickets in a row that left a listed test flaky', () => {
    const listed = new Map([
      ['r1/02', ['a']],
      ['r1/03', ['b']],
      ['r1/04', ['c']],
    ])
    const merged = new Map([
      ['r1/03', '4'],
      ['r1/02', '2'],
    ])
    const run = (flakes: Flake[]) => noEffectRun(testsOf(flakes), listed, merged)
    expect(run([flake('r1/01', '9', ['a', 'b'])])).toBe(2)
    // The older one did nothing, and the one after it helped.
    expect(run([flake('r1/01', '3', ['a']), flake('r1/01', '1', ['b'])])).toBe(0)
  })

  test('the ticket names each test and passes the ticket checks, also with long names', () => {
    const tests = Array.from({ length: 12 }, (_, i) => `test ${i} ${'x'.repeat(300)}`)
    const t = flakyTicket({ tests, checks: ['make test', 'make lint'] })
    expect(t.title).toBe('Make the flaky tests of the run steady')
    expect(t.text).toContain('test 11 ')
    expect(t.text).toContain('- `make test`\n- `make lint`')
    expect(checkTicketFile('05.md', t.text).checks.filter((c) => !c.ok)).toEqual([])
  })
})
