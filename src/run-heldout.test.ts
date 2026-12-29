/** The drawer of the final held-out run: a list beside a matrix by ticket. See #ui-board-plan-heldout. */
import { describe, expect, test } from 'bun:test'
import { evidenceHref, heldoutSection, outputKey, tail, TAIL_LINES } from '../web/run-heldout.js'
import type { EvidenceIndex, EvidenceState } from './heldout-evidence.ts'
import { foldRunView, passHistory, stepDetail } from './run-view.ts'
import { busy, input } from './testing/run-fixture.ts'

const step = (id: string, ticket: string, state: EvidenceState, files: string[] = []) => ({
  id,
  ticket,
  title: `step ${id}`,
  text: 'Given a list',
  state,
  files,
  ...(state === 'pass' ? { ms: 1000, startedAt: '2026-03-01T08:00:00Z', endedAt: '2026-03-01T08:00:01Z' } : {}),
})
const index: EvidenceIndex = {
  label: 'final-1',
  startedAt: '2026-03-01T08:00:00Z',
  steps: [
    step('01.1', 'v0/01', 'pass'),
    step('01.2', 'v0/01', 'fail', ['output.txt', 'shot.png', 'log.json']),
    step('02.1', 'v0/02', 'running'),
    step('02.2', 'v0/02', 'waiting'),
    step('02.3', 'v0/02', 'not-run'),
  ],
}
const stopped = { ...index, endedAt: undefined }
const l = busy()
const i = input(l, { evidence: [index] })
const map = foldRunView(i)
const detail = stepDetail(i, 'val.run')
const tref = (id: string) => `[${id}]`
const section = (ui: Parameters<typeof heldoutSection>[2], heldout: EvidenceIndex | null | undefined = index) =>
  heldoutSection(map, detail, ui, { tref, heldout })
const rows = (html: string) => [...html.matchAll(/class="ho-row[^"]*" data-item="h([^"]+)"/g)].map((m) => m[1])

describe('the section', () => {
  test('it opens on the red and running steps, with the running one first', () => {
    const s = section({ item: null })
    expect(rows(s.main)).toEqual(['02.1', '01.2'])
    expect(s.banner).toBe('Pass 1: 3 of 5 steps ran, 1 red')
    expect(s.sub).toContain('1 passed · 1 running · 1 waiting · 1 not run')
    // One pass has nothing to compare with.
    expect(s.main).not.toContain('Since the pass before')
    expect(s.main).not.toContain('data-filter="ho:fixed"')
  })

  test('with nothing red or running it opens on all steps', () => {
    const green = { ...index, steps: [step('01.1', 'v0/01', 'pass'), step('02.1', 'v0/02', 'pass')] }
    expect(rows(section({ item: null }, green).main)).toEqual(['01.1', '02.1'])
  })

  test('each step has one dot in the matrix, grouped by ticket', () => {
    const html = section({ item: 'h01.2' }).main
    expect([...html.matchAll(/class="ho-dot [a-z-]+( on)?" data-item="h/g)]).toHaveLength(5)
    expect([...html.matchAll(/class="ho-tile/g)]).toHaveLength(2)
    expect(html).toContain('class="ho-row on" data-item="h01.2"')
  })

  test('a filter and a ticket narrow the list, not the matrix', () => {
    expect(rows(section({ item: null, filter: { ho: 'all' } }).main)).toHaveLength(5)
    expect(rows(section({ item: null, filter: { ho: 'not-run' } }).main)).toEqual(['02.3'])
    const one = section({ item: null, hoTicket: 'v0/01' })
    expect(rows(one.main)).toEqual(['01.1', '01.2'])
    expect(one.main).toContain('[v0/01] only')
  })

  test('with no index it says that no run started, or that it loads', () => {
    expect(section({ item: null }, null).banner).toBe('No final held-out run has started')
    expect(heldoutSection(map, { step: 'val.run' }, { item: null }, { tref }).banner).toBe('Loading…')
  })

  test('a run whose process ended says that it stopped', () => {
    const dead = input(l, { evidence: [stopped], alive: () => false })
    const s = heldoutSection(foldRunView(dead), stepDetail(dead, 'val.run'), { item: null }, { tref, heldout: stopped })
    expect(s.sub).toContain('stopped before its end')
  })
})

describe('one step', () => {
  test('a red step shows its scenario, output, screenshots and files', () => {
    const view = section({ item: 'h01.2' }).view!('h01.2')!
    expect(view).toMatchObject({ id: 'step 01.2', word: 'red', state: 'fail' })
    expect(view.body).toContain('Given a list')
    expect(view.body).toContain('Loading…')
    expect(view.body).toContain('<img src="/api/plan/heldout-file?')
    expect(view.body).toContain('log.json</a>')
  })

  test('the output is shown when the loaded one is of this step', () => {
    const red = index.steps[1]!
    const loaded = heldoutSection(
      map,
      detail,
      { item: 'h01.2' },
      { tref, heldout: index, output: { key: outputKey(index, red), text: 'boom' } },
    )
    expect(loaded.view!('h01.2')!.body).toContain('>boom</pre>')
  })

  test('a step with no output says why, and an unknown row opens nothing', () => {
    const s = section({ item: null })
    expect(s.view!('h02.2')!.body).toContain('The test has not ended.')
    expect(s.view!('h01.1')!.body).toContain('No output was kept.')
    expect(s.view!('h99')).toBeNull()
    expect(s.view!('s1')).toBeNull()
  })

  test('the address of a file and the tail of a long output', () => {
    expect(evidenceHref('v0', 'final-1', '01.2', 'a b.png', '/p/x')).toBe(
      '/p/x/api/plan/heldout-file?run=v0&label=final-1&step=01.2&name=a%20b.png',
    )
    expect(tail('a\nb')).toBe('a\nb')
    const long = Array.from({ length: TAIL_LINES + 3 }, (_, n) => String(n)).join('\n')
    expect(tail(long)).toStartWith('… 3 earlier lines\n3\n')
  })
})

describe('more than one pass', () => {
  const before: EvidenceIndex = {
    label: 'final-0',
    startedAt: '2026-03-01T06:00:00Z',
    endedAt: '2026-03-01T06:30:00Z',
    steps: [
      { ...step('01.1', 'v0/01', 'fail'), text: 'Given an old list' },
      step('01.2', 'v0/01', 'pass'),
      step('02.1', 'v0/02', 'fail'),
      step('02.2', 'v0/02', 'pass'),
      step('02.3', 'v0/02', 'pass'),
    ],
  }
  const now = input(l, { evidence: [before, index] })
  const two = { ...index, history: passHistory([before, index]) }
  const show = (ui: Parameters<typeof heldoutSection>[2]) =>
    heldoutSection(foldRunView(now), stepDetail(now, 'val.run'), ui, { tref, heldout: two })

  test('each pass shows its time and counts, and what changed since the pass before', () => {
    const { main, banner } = show({ item: null })
    expect(banner).toStartWith('Pass 2:')
    expect(main).toContain('1 fixed (1 by a new text) · 1 new red · 0 still red')
    expect(main).toContain('30m')
    expect(main).toContain('first pass')
  })

  test('new red and fixed steps have a filter, a word in the list and a ring in the matrix', () => {
    expect(rows(show({ item: null, filter: { ho: 'new' } }).main)).toEqual(['01.2'])
    const fixed = show({ item: null, filter: { ho: 'fixed' } }).main
    expect(rows(fixed)).toEqual(['01.1'])
    expect(fixed).toContain('class="ho-newtext">new text<')
    expect(fixed).toContain('class="ho-dot pass chg-fixed" data-item="h01.1"')
    expect(fixed).toContain('class="ho-dot fail chg-new-red" data-item="h01.2"')
  })

  test('the drawer of a step shows its result in each pass and warns of a rewritten text', () => {
    const body = show({ item: 'h01.1' }).view!('h01.1')!.body
    expect(body).toContain('This step in each pass')
    expect(body).toContain('rewritten')
    expect(body).toContain('not progress of the product')
    expect(show({ item: 'h01.2' }).view!('h01.2')!.body).not.toContain('not progress of the product')
  })
})
