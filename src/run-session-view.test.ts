/** One agent session in a drawer, the same view for every step and ticket. See #ui-board. */
import { describe, expect, test } from 'bun:test'
import { logHTML, sessionState, sessionTable, sessionTitle, sessionView } from '../web/run-session-view.js'
import type { SessionRow } from './run-view-read.ts'

const session = (more: Partial<SessionRow> = {}): SessionRow => ({
  id: 7,
  step: 'plan.bodies',
  name: 'body-writer-2',
  role: 'Body writer',
  build: 'v0@1',
  startedAt: '2026-03-01T08:00:00Z',
  endedAt: '2026-03-01T08:01:00Z',
  ms: 60_000,
  state: 'ok',
  costUsd: 1.5,
  turns: 4,
  ...more,
})
const tref = (id: string) => `[${id}]`
const view = (data: Parameters<typeof sessionView>[0], loading = false) => sessionView(data, { tref, loading })
const transcript = (more = {}) => ({ log: [{ text: 'did a thing', at: '2026-03-01T08:00:30Z' }], cut: 0, wrote: [], ...more })

describe('a session', () => {
  test('its title is its role, with the number of its name', () => {
    expect(sessionTitle(session())).toBe('Body writer 2')
    expect(sessionTitle(session({ name: 'pass-1', role: 'Builder', pass: 1 }))).toBe('Builder 1')
    expect(sessionTitle(session({ name: 'grade-2', role: 'Grader', pass: 3 }))).toBe('Grader 2, pass 3')
    expect(sessionState(session({ state: 'bad' as never }))[1]).toBe('no end')
  })

  test('the table has one row for each session, and marks the open one', () => {
    const html = sessionTable([session({ ticket: 'v0/01' }), session({ id: 8, turns: undefined, costUsd: undefined })], {
      item: 's8',
      extra: [{ h: 'Extra', cell: (s) => s.id }],
    })
    expect(html).toContain('data-item="s7"')
    expect(html).toContain('<tr data-item="s8" class="on"')
    expect(html).toContain('not recorded')
    expect(html).toContain('<th>Extra</th>')
    expect(sessionTable([])).toContain('This run has no session here.')
  })

  test('the log says how many lines it leaves out, or why it is empty', () => {
    expect(logHTML([{ text: '<a>' }], { cut: 3 })).toContain('the last 1 lines, 3 earlier lines are in the file')
    expect(logHTML([], { running: true })).toContain('wrote no line yet')
    expect(logHTML([])).toContain('holds no line')
  })
})

describe('the drawer of a session', () => {
  test('a writer shows the tickets it wrote, its numbers and its log', () => {
    const v = view({ session: session({ file: 'a.jsonl', model: 'claude-x-1' }), transcript: transcript({ wrote: ['v0/01'] }) })
    expect(v).toMatchObject({ id: 'body-writer-2', title: 'Body writer 2', state: 'done', word: 'done' })
    expect(v.body).toContain('Tickets it wrote · 1')
    expect(v.body).toContain('[v0/01]')
    expect(v.body).toContain('did a thing')
    expect(v.body).toContain('a.jsonl')
    expect(v.stats).toContain('$1.50')
    expect(v.stats).toContain('x-1')
  })

  test('a review shows its findings by severity', () => {
    const findings = [{ severity: 'high', ticket: '02', text: 'breaks' }, { severity: 'medium', text: 'odd' }, { text: 'note' }]
    const v = view({ session: session(), transcript: transcript({ findings, final: 'x' }) })
    expect(v.body).toContain('Findings · 3')
    expect(v.body).toContain('sev major')
    expect(v.body).toContain('sev minor')
    expect(v.body).toContain('sev note')
    expect(v.body).not.toContain('Final reply')
  })

  test('an overseer call shows its reply and no log', () => {
    const v = view({
      session: session({ ticket: 'v0/01' }),
      verdict: { check: 'progress', verdict: 'moving', reason: '' },
      transcript: transcript(),
    })
    expect(v.id).toBe('v0/01 · body-writer-2')
    expect(v.body).toContain('Reply of the overseer')
    expect(v.body).not.toContain('did a thing')
    expect(view({ session: session(), verdict: { check: 'progress', verdict: 'looping', reason: 'again' } }).body).toContain('again')
  })

  test('a judge shows its answer, and a plain reply shows as text', () => {
    const answer = (json: Record<string, unknown>) => view({ session: session(), transcript: transcript({ json }) }).body
    expect(answer({ verdict: 'product', why: 'w', card: 'c' })).toContain('Card: #c')
    expect(answer({ cause: 'step', why: 'w' })).toContain('Cause: <b>step</b>')
    expect(answer({ cause: { a: 1 } })).toContain('{&quot;a&quot;:1}')
    expect(answer({ title: 't' })).toContain('<p>t</p>')
    expect(answer({ other: 1 })).not.toContain('Answer')
    expect(view({ session: session(), transcript: transcript({ final: 'plain' }) }).body).toContain('Final reply')
  })

  test('it says when the log loads, is missing, or never existed, and names an error', () => {
    expect(view({ session: session() }, true).body).toContain('Loading the log…')
    expect(view({ session: session({ file: 'gone' }) }).body).toContain('not there')
    expect(view({ session: session() }).body).toContain('no transcript of its own')
    expect(view({ session: session({ state: 'error', error: 'boom' }) }).banner).toContain('boom')
    expect(view({ session: session({ state: 'error', result: 'silent' }) }).banner).toContain('silent')
    expect(view({ session: session({ state: 'run', endedAt: undefined }) }).stats).toContain('running')
  })
})
