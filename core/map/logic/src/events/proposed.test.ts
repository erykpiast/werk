import { expect, test } from 'bun:test'
import { applyChecked } from '../fold.ts'
import { deriveMarks } from '../marks.ts'
import { createMapRegistry } from '../rules.ts'
import { accept, add, asideOf, decided, event, fold, link } from './testkit.ts'

const propose = (id: string, fields: Record<string, unknown> = {}) => event('map:proposed', { id, ...fields })
const discard = (id: string) => event('map:proposal-discarded', { id })

/** Q is decided by me with a body of two blocks, and D depends on Q and K is its child. */
const base = () => [...decided('q', [], { body: 'one\n\ntwo', why: 'Old why.' }), ...decided('d', ['q']), ...decided('k', [], { parent: 'q' })]

test('an ops list that leaves out a block of the body is refused and prints that block', () => {
  const [line] = asideOf(...base(), propose('q', { ops: [{ tag: 'kept', old: 'one' }] }))
  expect(line).toContain('leave out 1 block')
  expect(line).toContain('"two"')
})

test('a proposal stages one pending change and the card keeps its words until the accept', () => {
  const map = fold(
    ...base(),
    propose('q', {
      title: 'New title',
      ops: [
        { tag: 'kept', old: 'one' },
        { tag: 'removed', old: 'two' },
        { tag: 'new', new: 'three' },
      ],
    }),
  )
  const card = map.cards.get('q')
  expect(card?.title).toBe('Q')
  expect(card?.body).toBe('one\n\ntwo')
  expect(card?.pending).toMatchObject({ kind: 'words', title: 'New title', body: 'one\n\nthree', reasons: [] })
  expect(map.setAside).toEqual([])
})

test('accepting a new why on a decided card keeps it decided and marks its dependants stale with the trace amended', () => {
  const map = fold(...base(), propose('q', { why: 'New why.' }), accept('q'))
  expect(map.setAside).toEqual([])
  const card = map.cards.get('q')
  expect([card?.status, card?.why, card?.pending]).toEqual(['decided', 'New why.', null])
  const marks = deriveMarks(map)
  expect([...marks.stale].sort()).toEqual(['d', 'k'])
  expect(marks.staleTraces.get('d')).toMatchObject([{ origin: 'q', kind: 'amended', why: 'New why.', link: 'depends_on', linkWhy: 'd takes q' }])
  expect(marks.staleTraces.get('k')?.[0]).toMatchObject({ kind: 'amended', link: 'refines' })
})

test('an amend that changes only the title marks with the new title, and one that changes only the body marks with no sentence', () => {
  const titled = deriveMarks(fold(...base(), propose('q', { title: 'Better' }), accept('q')))
  expect(titled.staleTraces.get('d')?.[0]?.why).toBe('Better')
  const body = deriveMarks(
    fold(
      ...base(),
      propose('q', {
        ops: [
          { tag: 'kept', old: 'one' },
          { tag: 'kept', old: 'two' },
          { tag: 'new', new: 'x' },
        ],
      }),
      accept('q'),
    ),
  )
  expect(body.staleTraces.get('d')?.[0]).toMatchObject({ kind: 'amended', why: '' })
})

test('an amend clears the stale marks of the card itself', () => {
  const stale = [
    ...base(),
    event('map:reopened', { id: 'q', reason: 'invalidated', why: 'x' }),
    event('map:status-set', { id: 'q', status: 'decided' }),
  ]
  expect([...deriveMarks(fold(...stale)).stale]).toContain('d')
  const map = fold(...stale, propose('d', { why: 'New.' }), accept('d'))
  expect(map.setAside).toEqual([])
  expect([...deriveMarks(map).stale]).not.toContain('d')
})

test('accepting on an open or proto card marks nothing', () => {
  const open = [...decided('b', ['q']), add('o'), accept('o')]
  const map = fold(...decided('q'), ...open, link('o', 'q', 'depends_on', 'o takes q'), propose('o', { why: 'Changed.' }), accept('o'))
  expect(map.setAside).toEqual([])
  expect(map.cards.get('o')?.why).toBe('Changed.')
  expect(map.changes).toEqual([])
})

test('a proposed new reason on an existing link replaces the reason on accept, and the mark of the link stays the same link', () => {
  const staged = fold(...base(), propose('d', { reasons: [{ to: 'q', why: 'A new reason.' }] }))
  expect(staged.links.find((l) => l.from === 'd')?.why).toBe('d takes q')
  const map = fold(...base(), propose('d', { reasons: [{ to: 'q', why: 'A new reason.' }] }), accept('d'))
  expect(map.setAside).toEqual([])
  expect(map.links.find((l) => l.from === 'd')?.why).toBe('A new reason.')
})

test('a reason for a stranger or an empty reason is refused and prints the targets', () => {
  const [stranger] = asideOf(...base(), propose('d', { reasons: [{ to: 'k', why: 'x' }] }))
  expect(stranger).toContain('#d depends on #q')
  expect(asideOf(...base(), propose('q', { reasons: [{ to: 'd', why: 'x' }] }))[0]).toContain('#q has no depends_on link')
  expect(asideOf(...base(), propose('d', { reasons: [{ to: 'q', why: '  ' }] }))[0]).toContain('is empty')
})

test('a direct relink with a new reason on a real card is refused and names the proposal, and the same reason is no change', () => {
  expect(asideOf(...base(), link('d', 'q', 'depends_on', 'Another.'))[0]).toContain('werk propose d --depends-why q=')
  expect(asideOf(...base(), link('d', 'q', 'depends_on', 'd takes q'))).toEqual([])
})

test('a card holds one pending change: a pending removal refuses a proposal, and a proposal refuses a removal and a second proposal', () => {
  const removal = event('map:removal-proposed', { id: 'q', reparent: false })
  expect(asideOf(...base(), removal, propose('q', { why: 'x' }))[0]).toContain('already has a pending change')
  expect(asideOf(...base(), propose('q', { why: 'x' }), removal)[0]).toContain('already has a pending change')
  expect(asideOf(...base(), propose('q', { why: 'x' }), propose('q', { why: 'y' }))[0]).toContain('already has a pending change')
})

test('a proposal needs a change, a real card, a title with words, a known who and a waiver with its reason', () => {
  expect(asideOf(...base(), propose('q'))[0]).toContain('changes something')
  expect(asideOf(add('g'), propose('g', { why: 'x' }))[0]).toContain('is a ghost')
  expect(asideOf(...base(), propose('nope', { why: 'x' }))[0]).toContain('no node #nope in the map')
  expect(asideOf(...base(), propose('q', { title: ' ' }))[0]).toContain('needs a title')
  expect(asideOf(...base(), propose('q', { who: 'them' }))[0]).toContain('you, me or prototype')
  expect(asideOf(...base(), propose('q', { noBasis: '' }))[0]).toContain('werk propose q --no-basis')
  expect(asideOf(...base(), propose('q', { ops: 'x' }))[0]).toContain('ops')
  expect(asideOf(add('o', { kind: 'option', parent: null }), propose('o', { why: 'x' }))[0]).toContain('an option')
})

test('a discard drops the pending change, and the card keeps its words and takes another proposal', () => {
  const map = fold(...base(), propose('q', { why: 'x' }), discard('q'), propose('q', { why: 'y' }))
  expect(map.setAside).toEqual([])
  expect(map.cards.get('q')?.pending).toMatchObject({ why: 'y' })
  expect(asideOf(...base(), discard('q'))[0]).toContain('no pending change of words')
  expect(asideOf(...base(), event('map:removal-proposed', { id: 'q', reparent: false }), discard('q'))[0]).toContain('no pending change of words')
  expect(asideOf(...base(), propose('q', { why: 'x' }), event('map:removal-discarded', { id: 'q' }))[0]).toContain('no pending change')
})

test('a decided card refuses a retitle and an edit and names the proposal, and so does a card with a pending change', () => {
  expect(asideOf(...base(), event('map:retitled', { id: 'q', title: 'T' }))[0]).toContain('werk propose q')
  expect(asideOf(...base(), event('map:edited', { id: 'q', who: 'you' }))[0]).toContain('werk propose q')
  const open = [add('o'), accept('o'), propose('o', { why: 'x' })]
  expect(asideOf(...open, event('map:retitled', { id: 'o', title: 'T' }))[0]).toContain('pending change')
})

test('who decides changes by an amend, and the decide check runs on the new version', () => {
  const map = fold(...base(), propose('q', { who: 'you' }), accept('q'))
  expect(map.setAside[0]?.rule).toContain('option: no option was weighed')
  const weighed = fold(...base(), propose('q', { who: 'you', unchallenged: 'No other way.' }), accept('q'))
  expect(weighed.setAside).toEqual([])
  expect(weighed.cards.get('q')).toMatchObject({ who: 'you', unchallenged: 'No other way.' })
  expect(deriveMarks(weighed).stale.has('d')).toBe(true)
})

test('an amend of a card that has no kill criterion is refused at the accept, and a criterion added first lets it pass', () => {
  // A card decided before kill criteria were required: the fold of an old log gives it none.
  const legacy = () => {
    const map = fold(...base(), propose('q', { why: 'New.' }))
    const card = map.cards.get('q')
    if (card) card.kills = []
    return map
  }
  const refused = legacy()
  expect(() => applyChecked(refused, [accept('q')], createMapRegistry())).toThrow('kill: no kill criterion')
  expect(refused.cards.get('q')?.why).toBe('Old why.')
  const fixed = legacy()
  applyChecked(fixed, [event('map:kill-added', { id: 'q', form: 'revisit' }), accept('q')], createMapRegistry())
  expect(fixed.cards.get('q')?.why).toBe('New.')
})

test('a stale basis holds the amend back', () => {
  const stale = [...base(), event('map:reopened', { id: 'q', reason: 'postponed', why: 'x' }), propose('d', { why: 'New.' }), accept('d')]
  expect(asideOf(...stale).at(-1)).toContain('basis')
})
