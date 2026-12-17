import { expect, test } from 'bun:test'
import { accept, add, decided, event, fold, link, reopen } from './events/testkit.ts'
import { cardView } from './card-view.ts'

const base = () => [
  add('a', { why: 'Why a.', body: 'Body a.', who: 'you' }),
  accept('a'),
  add('b', { parent: 'a' }),
  accept('b'),
  add('c', { parent: 'b' }),
  accept('c'),
]

test('a card page holds the hero, the path from the top card, and no tile for a leaf', () => {
  const view = cardView(fold(...base()), 'b')
  expect(view?.hero).toMatchObject({ id: 'b', depth: 2, below: 1, who: null, body: '' })
  expect(view?.trail.map((step) => step.id)).toEqual(['what', 'a', 'b'])
  expect(view?.trail[2]?.title).toBe('B')
  expect(cardView(fold(...base()), 'c')?.subcards).toEqual([])
  expect(cardView(fold(...base()), 'a')?.hero.body).toBe('Body a.')
})

test('real sub-cards come in log order and the proposed ones last', () => {
  const state = fold(
    add('a'),
    accept('a'),
    add('ghost', { parent: 'a' }),
    add('x', { parent: 'a' }),
    accept('x'),
    add('y', { parent: 'a' }),
    accept('y'),
  )
  const view = cardView(state, 'a')
  expect(view?.subcards.map((tile) => `${tile.id}${tile.ghost ? '*' : ''}`)).toEqual(['x', 'y', 'ghost*'])
})

test('a missing node and a proposed node have no page', () => {
  const state = fold(add('a'), accept('a'), add('ghost', { parent: 'a' }))
  expect(cardView(state, 'nothing')).toBeUndefined()
  expect(cardView(state, 'ghost')).toBeUndefined()
  expect(cardView(state, 'a')?.ids).toContain('ghost')
})

test('a tile counts the cards below it and the evidence it cites, ghosts left out', () => {
  const state = fold(
    add('a'),
    accept('a'),
    add('b', { parent: 'a' }),
    accept('b'),
    add('c', { parent: 'b' }),
    accept('c'),
    add('g', { parent: 'b' }),
    add('s', { kind: 'source', parent: null, finding: 'Found.' }),
    accept('s'),
    link('a', 's', 'supported_by'),
  )
  const [tile] = cardView(state, 'what')?.subcards ?? []
  expect(tile).toMatchObject({ id: 'a', below: 2, evidence: 1 })
})

test('an option shows under the options of its card, real before proposed, with its reason for losing', () => {
  const state = fold(
    add('a'),
    accept('a'),
    add('o1', { kind: 'option', parent: null, whyNot: 'Lost one.' }),
    link('o1', 'a', 'alternative_to'),
    add('o2', { kind: 'option', parent: null, whyNot: 'Lost two.' }),
    accept('o2'),
    link('o2', 'a', 'alternative_to'),
  )
  const view = cardView(state, 'a')
  expect(view?.options.map((tile) => tile.id)).toEqual(['o2', 'o1'])
  expect(view?.options[0]?.reason).toBe('Lost two.')
  expect(view?.subcards).toEqual([])
})

test('a source reads its finding as its reason, and a stale card carries the stale mark', () => {
  const state = fold(
    add('s', { kind: 'source', parent: null, finding: 'It found.' }),
    accept('s'),
    ...decided('a'),
    ...decided('b', ['a']),
    reopen('a'),
  )
  expect(cardView(state, 's')?.hero.reason).toBe('It found.')
  expect(cardView(state, 'b')?.hero.stale).toBe(true)
  expect(cardView(state, 'a')?.hero.stale).toBe(false)
})

test('a postponed card and the card it pauses carry their own words', () => {
  const state = fold(...decided('a'), ...decided('b', ['a']), reopen('a', 'postponed'))
  expect(cardView(state, 'a')?.hero).toMatchObject({ postponed: true, paused: false })
  expect(cardView(state, 'b')?.hero).toMatchObject({ postponed: false, paused: true })
})

test('a decided card of the person with no option weighed is unchallenged', () => {
  const state = fold(
    add('a', { who: 'you', unchallenged: 'No other way.' }),
    event('map:kill-added', { id: 'a', form: 'revisit' }),
    event('map:status-set', { id: 'a', status: 'decided' }),
    accept('a'),
  )
  expect(cardView(state, 'a')?.hero.unchallenged).toBe(true)
})

test('a card page carries the rollup of its subtree, and an option page carries an empty one', () => {
  const state = fold(...base(), add('o', { kind: 'option', parent: null, whyNot: 'It lost.' }), accept('o'), link('o', 'a', 'alternative_to'))
  expect(cardView(state, 'a')?.hero.rollup).toMatchObject({ cards: 3, open: 3 })
  expect(cardView(state, 'o')?.hero.rollup.cards).toBe(0)
})
