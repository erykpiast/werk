/** What the bottom drawer shows for each step. See #ui-board. */
import { describe, expect, test } from 'bun:test'
import {
  aboutHTML,
  boxSessions,
  boxSessionsHTML,
  defaultTab,
  planLogHTML,
  stepSection,
  ticketSessionsHTML,
  ticketTable,
  ticketTabsHTML,
} from '../web/run-sections.js'
import type { SessionRow } from './run-view-read.ts'
import { foldRunView, STEP_IDS, type StepDetail, type StepId, stepDetail } from './run-view.ts'
import { busy, evidence, input, logs } from './testing/run-fixture.ts'

const ctx = {
  tref: (id: string) => `[${id}]`,
  ref: (card: string) => `#${card}`,
  md: (text: string) => `<md>${text}</md>`,
  tickets: new Map([['v0/01', { title: 'Ticket 01' }]]),
  approve: '<button>approve</button>',
}
const full = () => {
  const l = busy()
  l.b(66, 'ticket.decision', {
    id: 'v0/02',
    decision: 'd3',
    rule: 'Which day?',
    question: 'Which day?',
    by: 'arbiter',
    blocking: false,
  } as never)
  l.b(66, 'ticket.decision.no-card', { id: 'v0/02', decision: 'd3', why: 'too small' })
  const i = input(l, { evidence, planCards: [{ id: 'c1', title: 'A choice', why: 'w', body: 'the body' }] })
  return { i, map: foldRunView(i) }
}
const { i, map } = full()
/** A step as the server sends it, with what the transcripts add to its sessions. */
const detail = (id: StepId, from = i) => {
  const d = stepDetail(from, id)
  const sessions = d.sessions?.map(
    (s, n): SessionRow => ({
      ...s,
      ...(id === 'build.overseer'
        ? { verdict: { check: n ? 'permission' : 'progress', verdict: n ? 'denied' : 'looping', reason: 'r' } }
        : {}),
      ...(id === 'plan.bodies' ? { wrote: ['v0/01'] } : {}),
      ...(id === 'plan.review' ? { findings: 2 } : {}),
    }),
  )
  return { ...d, ...(sessions ? { sessions } : {}) } as Required<StepDetail> & { sessions: SessionRow[] }
}
const steps = STEP_IDS.filter((id) => id !== 'build.tickets')
const section = (id: StepId, ui: Record<string, unknown> = {}, more = {}) =>
  stepSection(map, id, detail(id), { item: null, ...ui }, { ...ctx, ...more })
const itemsOf = (html: string) => [...html.matchAll(/data-item="([^"]+)"/g)].map((m) => m[1]!)

describe('every step', () => {
  test.each(steps)('%s has a path, a sentence and its numbers, also while it loads', (id) => {
    const s = section(id)
    expect(s.path).toStartWith('v0 · ')
    expect(s.banner).toContain('class="sent"')
    expect(s.stats).toContain('Sessions')
    expect(s.rail).toContain('Done by')
    const loading = stepSection(map, id, null, { item: null }, ctx)
    expect(loading.main).toContain('Loading…')
    expect(loading.item).toBeNull()
  })

  test.each(steps)('%s opens a drawer for each row it lists', (id) => {
    const main = section(id).main
    // A row that goes to another step, or to a ticket, opens nothing here.
    const own = [...main.matchAll(/<(?:tr|button)(?![^>]*data-nav)[^>]*data-item="([^"]+)"/g)].map((m) => m[1]!)
    for (const item of own) {
      const view = section(id, { item }).item
      expect(view?.title).toBeTruthy()
      expect(view?.banner).toContain('class="sent"')
    }
    expect(section(id, { item: 'zz' }).item).toBeNull()
  })

  test('a run with no record says so in each step', () => {
    const empty = input(logs())
    const none = foldRunView(empty)
    for (const id of steps) {
      const s = stepSection(none, id, detail(id, empty), { item: null }, ctx)
      expect(s.banner).not.toContain('undefined')
      expect(s.main).not.toContain('NaN')
    }
  })
})

describe('the rows of the steps', () => {
  test('the body writers split into the first round and the rewrites', () => {
    expect(itemsOf(section('plan.bodies').main)).toHaveLength(2)
    expect(itemsOf(section('plan.bodies', { filter: { bodies: 'rewrite' } }).main)).toHaveLength(0)
    expect(section('plan.bodies').banner).toContain('the last session ended with an error')
    const done = { ...map, steps: { ...map.steps, 'plan.bodies': { ...map.steps['plan.bodies'], state: 'done' as const } } }
    expect(stepSection(done, 'plan.bodies', detail('plan.bodies'), { item: null }, ctx).banner).toContain('2 writers wrote 1 ticket')
    expect(section('plan.review').banner).toContain('1 review: 2 findings')
  })

  test('the overseer calls filter by their verdict', () => {
    const all = section('build.overseer')
    expect(all.banner).toContain('2 calls: 1 found a loop, 1 denied a command')
    expect(itemsOf(section('build.overseer', { filter: { overseer: 'denied' } }).main)).toHaveLength(1)
    expect(section('build.overseer', { filter: { overseer: 'none' } }).main).toContain('No call matches this filter.')
  })

  test('a red merge and a red full run have their own filter and drawer', () => {
    const merge = section('build.merge', { filter: { merge: 'red' } })
    expect(itemsOf(merge.main)).toHaveLength(1)
    expect(section('build.merge', { item: itemsOf(merge.main)[0] }).item).toMatchObject({ word: 'red' })
    const green = itemsOf(section('build.merge').main)[1]
    expect(section('build.merge', { item: green }).item!.banner).toContain('Merged at')
    const runs = itemsOf(section('build.full', { filter: { full: 'red' } }).main)
    expect(runs).toHaveLength(1)
    expect(section('build.full', { item: runs[0] }).item!.banner).toContain('make test')
    expect(section('build.full').banner).toContain('runs now')
  })

  test('a session row opens the session, loaded or not', () => {
    const [item] = itemsOf(section('plan.spec').main)
    const waiting = section('plan.spec', { item }).item!
    expect(waiting.body).toContain('Loading the log…')
    const row = detail('plan.spec').sessions[0]!
    const loaded = section('plan.spec', { item }, { session: { session: row, transcript: { log: [], cut: 0, wrote: [] } } }).item!
    expect(loaded.body).not.toContain('Loading the log…')
  })

  test('the decisions filter by who made them, and a settled one says where it is', () => {
    expect(itemsOf(section('end.collect').main)).toHaveLength(3)
    expect(itemsOf(section('end.collect', { filter: { decisions: 'arbiter' } }).main)).toHaveLength(1)
    expect(section('end.review').main).toContain('#names')
    expect(section('end.review').main).toContain('no card:')
    const words = itemsOf(section('end.collect').main).map((item) => section('end.collect', { item }).item!.word)
    expect(words.sort()).toEqual(['no card', 'on a card', 'question for you'])
  })

  test('a question that a later verdict replaced asks for nothing', () => {
    const l = busy()
    l.b(67, 'ticket.decision.superseded', { id: 'v0/01', decision: 'd1', why: 'the step passed' })
    const from = input(l, { evidence })
    expect(foldRunView(from).waits.map((x) => x.title)).not.toContain('1 question for you')
    const d = detail('end.collect', from)
    const show = (item: string | null) => stepSection(map, 'end.collect', d, { item }, ctx)
    const words = itemsOf(show(null).main).map((item) => show(item).item!.word)
    expect(words).toContain('replaced')
    expect(words).not.toContain('question for you')
  })

  test('the gates hold the approve control and what there is to judge', () => {
    const g2 = section('end.g2')
    expect(g2.main).toContain('<button>approve</button>')
    expect(g2.main).toContain('data-nav="val.run"')
    expect(g2.banner).toContain('G2 waits for you')
    expect(section('end.g2', {}, { cards: 'the cards' }).main).toContain('<md>the cards</md>')
    expect(section('plan.spec', {}, { spec: 'the spec' }).main).toContain('<md>the spec</md>')
    expect(section('plan.g1').main).toContain('approves')
  })

  test('a filed ticket links to its ticket, and a follow-up record too', () => {
    expect(section('loop.final').main).toContain('data-ticket="v0/05"')
    expect(section('loop.person').main).toContain('wrong colour')
    expect(section('loop.diagnose').banner).toContain('1 parked ticket')
    expect(ticketTable([])).toContain('No ticket.')
  })
})

describe('the ticket drawer', () => {
  const s = (name: string, pass: number, build = 'b1') => ({ id: pass, name, pass, build }) as SessionRow

  test('a box shows the sessions of its build and pass', () => {
    const all = [s('pass-1', 1), s('grade-1', 1), s('pass-2', 2), s('review-a', 1), s('pass-1', 1, 'b2')]
    expect(boxSessions(all, 'b1', 1, 'impl').map((x) => x.name)).toEqual(['pass-1'])
    expect(boxSessions(all, 'b1', 1, 'review:code').map((x) => x.name)).toEqual(['review-a'])
    expect(boxSessions(all, 'b1', 1, 'make')).toEqual([])
    expect(boxSessionsHTML([], 1)).toBe('')
    expect(boxSessionsHTML([s('pass-1', 1)], 1)).toContain('class="slog on" data-item="s1"')
  })

  test('its sessions name the overseer calls that its cost also holds', () => {
    expect(ticketSessionsHTML(undefined, null)).toContain('Loading…')
    expect(ticketSessionsHTML({ sessions: [], overseer: { calls: 2, costUsd: 1 } }, null)).toContain('Also 2 overseer calls, $1.00')
    expect(ticketSessionsHTML({ sessions: [], overseer: { calls: 0, costUsd: 0 } }, '3')).not.toContain('Also')
  })

  test('it opens on the tab that answers the first question', () => {
    expect(defaultTab({ column: 'building' })).toBe('pipeline')
    expect(defaultTab({ column: 'done' }, { loaded: true, report: true, rows: 1 })).toBe('report')
    expect(defaultTab({ column: 'done' }, { loaded: true, rows: 1 })).toBe('pipeline')
    expect(defaultTab({ column: 'ready' }, { loaded: true })).toBe('ticket')
    expect(defaultTab({ column: 'ready', passes: 1 })).toBe('pipeline')
    expect(defaultTab({ column: 'ready' })).toBe('ticket')
    expect(ticketTabsHTML('report')).toContain('class="dtab on" data-dtab="report"')
  })

  test('the log of the planner is under its step names', () => {
    expect(planLogHTML([], {})).toBe('')
    expect(planLogHTML([{ step: 'spec', text: '{"type":"rate_limit_event"}' }], {})).toBe('')
    const html = planLogHTML(
      [
        { step: 'spec', text: 'a' },
        { step: 'spec', text: 'b' },
        { step: 'x', text: 'c' },
      ],
      { spec: 'Spec writer' },
    )
    expect(html.match(/class="tl step"/g)).toHaveLength(2)
    expect(html).toContain('Spec writer')
    expect(aboutHTML(map, 'build.overseer')).toContain('Runs beside')
  })
})
