import { expect, test } from 'bun:test'
import { decideCall, decisionFields, latestObligation, runDecisions } from './decisions.ts'
import type { BoardEvent } from './events.ts'
import { boardView, foldBoard, refusal } from './fold.ts'

const at = '2026-01-01T00:00:00Z'
const ev = (type: string, fields: Record<string, unknown>, actor = 'agent'): BoardEvent => ({ type, at, actor, ...fields })
const planned = ev('board:planned', { id: 'w/01', title: 'One', blockedBy: [] })
const run = ev('board:run-started', { run: 'w.r1', subtree: 'w', pid: 1, commit: 'abc' })
const building = ev('board:moved', { id: 'w/01', to: 'building', maker: 'trigger', reason: '' })
const opened = ev('board:obligation-opened', { id: 'w/01', run: 'w.r1', obligation: 'build-w-01-1', cards: ['a', 'b'] })
const base = [planned, run, building, opened]

const call = {
  ticket: 'w/01',
  obligation: 'build-w-01-1',
  question: 'How long?',
  options: ['Short — cheap', 'Long — slow'],
  chosen: 'Short',
  rule: 'It is short.',
  why: 'cheap',
  review: 'It is too short',
  cards: ['#a', 'b'],
  basis: ['b — the limit'],
}
const decided = (extra: Partial<typeof call> & { unchallenged?: string } = {}) => {
  const read = decisionFields({ ...call, ...extra })
  if (!read.ok) throw new Error(read.error)
  return ev('board:decided', read.fields)
}

test('the start of a build opens an obligation that names its ticket and its cited cards, and each build opens its own', () => {
  const s = foldBoard(base)
  expect(s.obligations.get('build-w-01-1')).toEqual({
    id: 'build-w-01-1',
    ticket: 'w/01',
    run: 'w.r1',
    cards: ['a', 'b'],
    status: 'open',
    followed: [],
    decisions: 0,
  })
  const second = ev('board:obligation-opened', { id: 'w/01', run: 'w.r1', obligation: 'build-w-01-2', cards: [] })
  const both = foldBoard([...base, second])
  expect(latestObligation(both, 'w/01')?.id).toBe('build-w-01-2')
  expect(both.obligations.get('build-w-01-1')?.status).toBe('open')
  expect(refusal(s, opened)).toContain('open already')
  expect(refusal(s, ev('board:obligation-opened', { id: 'w/09', run: 'r', obligation: 'o', cards: [] }))).toContain('no ticket w/09')
  expect(refusal(s, ev('board:obligation-opened', { id: 'w/01', run: 'r', obligation: ' ', cards: [] }))).toContain('has an id')
  expect(refusal(s, ev('board:obligation-opened', { id: 'w/01', obligation: 'o2', cards: [] }))).toContain('names its run')
  expect(refusal(s, ev('board:obligation-opened', { id: 'w/01', run: 'r', obligation: 'o2', cards: 'a' }))).toContain('cites')
})

test('a record of no new decision closes the obligation once, and names decided cards', () => {
  const followed = ev('board:followed', { id: 'w/01', obligation: 'build-w-01-1', cards: ['a'] })
  const s = foldBoard([...base, followed])
  expect(s.obligations.get('build-w-01-1')).toMatchObject({ status: 'followed', followed: ['a'] })
  expect(refusal(s, followed)).toContain('closed already')
  const open = foldBoard(base)
  expect(refusal(open, ev('board:followed', { id: 'w/01', obligation: 'nope', cards: ['a'] }))).toContain('no obligation nope')
  expect(refusal(open, ev('board:followed', { id: 'w/01', obligation: 'build-w-01-1', cards: [] }))).toContain('names the decided cards')
  const other = foldBoard([planned, ev('board:planned', { id: 'w/02', title: 'Two', blockedBy: [] }), run, building, opened])
  expect(refusal(other, ev('board:followed', { id: 'w/02', obligation: 'build-w-01-1', cards: ['a'] }))).toContain('belongs to w/01')
})

test('a decision closes the obligation, keeps the chosen option by its place, and binds the run that holds it', () => {
  const s = foldBoard([...base, decided()])
  expect(s.obligations.get('build-w-01-1')).toMatchObject({ status: 'decided', decisions: 1 })
  expect(s.decisions).toEqual([
    {
      id: 'w-01-d1',
      ticket: 'w/01',
      run: 'w.r1',
      obligation: 'build-w-01-1',
      question: 'How long?',
      options: [
        { label: 'Short', why: 'cheap' },
        { label: 'Long', why: 'slow' },
      ],
      chosen: 0,
      rule: 'It is short.',
      why: 'cheap',
      review: 'It is too short',
      card: 'a',
      basis: [{ card: 'b', reason: 'the limit' }],
    },
  ])
  // A pass that makes three choices records three, and the numbers count on.
  const three = foldBoard([...base, decided(), decided(), decided()])
  expect(three.decisions.map((d) => d.id)).toEqual(['w-01-d1', 'w-01-d2', 'w-01-d3'])
  expect(runDecisions(three, 'w.r1')).toHaveLength(3)
  expect(runDecisions(three, 'other')).toEqual([])
  expect(boardView(three).decisions).toHaveLength(3)
  expect(boardView(three).obligations).toHaveLength(1)
})

test('a decision with one option is refused unless it states that no other option was weighed, and the refusal prints the fixing call', () => {
  const one = { options: ['Cap at 5'], chosen: 'Cap at 5' }
  const s = foldBoard(base)
  const bare = decided(one)
  const why = refusal(s, bare) ?? ''
  expect(why).toContain('needs the statement that no other option was weighed')
  expect(why).toContain('werk decide w/01 --question "How long?" --option "Cap at 5" --chosen "Cap at 5"')
  expect(why).toContain('--card a --card b --basis "b — the limit" --unchallenged "<why no other option was weighed>"')
  expect(foldBoard([...base, bare]).setAside[0]?.why).toBe(why)
  expect(foldBoard([...base, bare]).decisions).toEqual([])
  const statement = decided({ ...one, unchallenged: 'no other cap was weighed' })
  expect(refusal(s, statement)).toBeUndefined()
  expect(foldBoard([...base, statement]).decisions[0]).toMatchObject({ unchallenged: 'no other cap was weighed' })
  // The statement belongs to a one-option decision only.
  expect(refusal(s, decided({ unchallenged: 'none' }))).toContain('carries no statement')
})

test('a decision with a missing field, an unknown obligation or an unreadable list is refused', () => {
  const s = foldBoard(base)
  const good = decided()
  for (const field of ['question', 'rule', 'why', 'review', 'card']) {
    expect(refusal(s, { ...good, [field]: ' ' })).toContain(`needs its ${field === 'review' ? 'review condition' : field}`)
  }
  expect(refusal(s, { ...good, obligation: 'nope' })).toContain('no obligation nope')
  expect(refusal(s, { ...good, id: 'w/09' })).toContain('no ticket w/09')
  expect(refusal(s, { ...good, id: undefined })).toContain('names no ticket')
  expect(refusal(s, { ...good, options: [] })).toContain('lists its options')
  expect(refusal(s, { ...good, options: [{ label: '' }] })).toContain('lists its options')
  expect(refusal(s, { ...good, chosen: 7 })).toContain('one of the options')
  expect(refusal(s, { ...good, basis: [{ card: 'b' }] })).toContain('gives the reason')
  expect(
    refusal(s, {
      ...good,
      basis: [
        { card: 'b', reason: 'x' },
        { card: 'b', reason: 'y' },
      ],
    }),
  ).toContain('one basis line')
  expect(refusal(s, { ...good, basis: [{ card: 'a', reason: 'x' }] })).toContain('not also a basis line')
  const other = foldBoard([planned, ev('board:planned', { id: 'w/02', title: 'Two', blockedBy: [] }), run, building, opened])
  expect(refusal(other, { ...good, id: 'w/02' })).toContain('belongs to w/01')
})

test('a decide call is read into the fields of the event: the chosen label joins the options when none has it, and every basis line is checked', () => {
  const joined = decisionFields({ ...call, chosen: 'Medium' })
  expect(joined.ok && joined.fields).toMatchObject({ chosen: 2, options: [{ label: 'Short' }, { label: 'Long' }, { label: 'Medium', why: '' }] })
  const ascii = decisionFields({ ...call, options: ['Short - cheap', 'Long'] })
  expect(ascii.ok && ascii.fields.options).toEqual([
    { label: 'Short', why: 'cheap' },
    { label: 'Long', why: '' },
  ])
  const bad = (change: Partial<typeof call>) => {
    const read = decisionFields({ ...call, ...change })
    return read.ok ? '' : read.error
  }
  expect(bad({ cards: [] })).toContain('refines a card')
  expect(bad({ options: [' — x'] })).toContain('an option has a label')
  expect(bad({ basis: ['z — why'] })).toContain('names a card that no --card cites')
  expect(bad({ basis: ['b'] })).toContain('gives no reason')
  expect(bad({ basis: ['b — x', '#b — y'] })).toContain('two basis lines')
  expect(bad({ basis: [] })).toContain('card b has no basis line')
  const same = decisionFields({ ...call, cards: ['a', '#a', 'b'] })
  expect(same.ok && same.fields.card).toBe('a')
})

test('the fixing call keeps every word of the decision, and tolerates a half-written event', () => {
  expect(decideCall(decided())).toBe(
    'werk decide w/01 --question "How long?" --option "Short — cheap" --option "Long — slow" --chosen "Short" --rule "It is short." --why "cheap" --review "It is too short" --card a --card b --basis "b — the limit"',
  )
  expect(decideCall(ev('board:decided', { id: 'w/01' }))).toContain('--chosen ""')
})

test('the cards a run proposed are recorded once, before the run ends', () => {
  const proposed = ev('board:cards-proposed', { run: 'w.r1', cards: ['w-01-d1'] })
  const s = foldBoard([run, proposed])
  expect(s.runs.get('w.r1')?.proposed).toEqual(['w-01-d1'])
  expect(refusal(s, proposed)).toContain('became proposed cards already')
  expect(refusal(foldBoard([run]), ev('board:cards-proposed', { run: 'w.r1', cards: 'x' }))).toContain('a list of card ids')
  expect(refusal(foldBoard([run]), ev('board:cards-proposed', { run: 'nope', cards: [] }))).toContain('no run nope')
  const ended = foldBoard([run, ev('board:run-ended', { run: 'w.r1', digest: 'd' })])
  expect(refusal(ended, proposed)).toContain('ended already')
})
