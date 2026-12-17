import { expect, test } from 'bun:test'
import { accept, add, asideOf, event, fold } from './testkit.ts'

const edit = (fields: Record<string, unknown>) => event('map:edited', { id: 'x', ...fields })
const real = [add('x'), accept('x')]

test('an edit changes the body and the why with one event, and leaves the rest', () => {
  const card = fold(...real, edit({ body: 'Body.', why: 'Why.' })).cards.get('x')
  expect(card).toMatchObject({ body: 'Body.', why: 'Why.', title: 'X', who: null })
})

test('an edit sets who decides and a waiver on a real card, and on a ghost', () => {
  expect(fold(...real, edit({ who: 'me', noBasis: 'a top card', unchallenged: 'none weighed' })).cards.get('x')).toMatchObject({
    who: 'me',
    noBasis: 'a top card',
    unchallenged: 'none weighed',
  })
  expect(fold(add('x'), edit({ who: 'you' })).cards.get('x')?.who).toBe('you')
})

test('an edit that changes nothing, or words and settings together, is refused', () => {
  expect(asideOf(...real, edit({}))[0]).toContain('an edit changes something')
  expect(asideOf(...real, edit({ body: 'B', who: 'me' }))).toEqual(['5: one edit changes words or settings, not both: make two calls'])
})

test('an edit of the words of a ghost or a decided card is refused, and so is an edit of who on a decided card', () => {
  expect(asideOf(add('x'), edit({ body: 'B' }))[0]).toContain('its words are frozen')
  expect(asideOf(event('map:edited', { id: 'what', why: 'W' }))[0]).toContain('is decided and frozen')
  expect(asideOf(event('map:edited', { id: 'what', who: 'me' }))[0]).toContain('is decided and frozen')
})

test('an edit with an unknown who, or with a waiver that has no reason, is refused', () => {
  expect(asideOf(...real, edit({ who: 'them' }))[0]).toContain('you, me or prototype')
  expect(asideOf(...real, edit({ noBasis: ' ' }))[0]).toContain('5: a waiver needs its reason as the value')
  expect(asideOf(...real, edit({ unchallenged: '' }))[0]).toContain('werk edit x --unchallenged "<the reason in words>"')
})
