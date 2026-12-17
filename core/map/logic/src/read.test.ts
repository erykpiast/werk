import { expect, test } from 'bun:test'
import { accept, add, fold, link } from './events/testkit.ts'
import { firstTopCard, proofOf, searchCards, termProblem } from './read.ts'

const map = fold(
  add('seat', { title: 'We charge per seat', why: 'Seats are what the buyer counts', body: 'Seat counts are monthly.' }),
  add('project', { title: 'Projects', why: 'Seat is mentioned once', status: 'proto' }),
  add('seat:opt0', { kind: 'option', parent: null, title: 'Per project', whyNot: 'Projects vary in size' }),
  add('ghosty', { title: 'Seat ghost' }),
  add('seat:opt1', { kind: 'option', parent: null, title: 'Flat', whyNot: 'Flat fee ignores size' }),
  link('seat:opt0', 'seat', 'alternative_to'),
  link('seat:opt1', 'seat', 'alternative_to'),
  add('src', { kind: 'source', parent: null, title: 'Interview', finding: 'Buyers count seats' }),
  link('seat', 'src', 'supported_by'),
  accept('seat'),
  accept('project'),
  accept('seat:opt0'),
  accept('src'),
)
const seat = map.cards.get('seat')
if (seat) seat.status = 'decided'

test('the proof of a card holds its options, excerpts and sources, a ghost option included', () => {
  const proof = proofOf(map, 'seat')
  expect(proof.options.map((o) => o.id)).toEqual(['seat:opt0', 'seat:opt1'])
  expect(proof.options[1]?.ghost).toBe(true)
  expect(proof.sources.map((s) => s.id)).toEqual(['src'])
  expect(proof.excerpts).toEqual([])
})

test('the first top card is the first real card with no parent', () => {
  expect(firstTopCard(map)?.id).toBe('what')
  expect(firstTopCard(fold())?.id).toBe('what')
})

test('a search with no term lists only decided cards', () => {
  expect(searchCards(map, { terms: [], statuses: [] }).map((m) => m.card.id)).toEqual(['what', 'how', 'seat'])
})

test('a search with a term reads every status, and ranks the most hits first', () => {
  const found = searchCards(map, { terms: ['SEAT'], statuses: [] })
  expect(found.map((m) => m.card.id)).toEqual(['seat', 'project'])
  expect(found[0]?.hits).toBeGreaterThan(found[1]?.hits ?? 99)
})

test('a search with two terms returns only cards that hold both', () => {
  expect(searchCards(map, { terms: ['seat', 'monthly'], statuses: [] }).map((m) => m.card.id)).toEqual(['seat'])
  expect(searchCards(map, { terms: ['seat', 'nothing'], statuses: [] })).toEqual([])
})

test('an option why-not is searched, a ghost never matches, and a status filter narrows', () => {
  expect(searchCards(map, { terms: ['vary in size'], statuses: [] }).map((m) => m.card.id)).toEqual(['seat'])
  expect(searchCards(map, { terms: ['ignores size'], statuses: [] })).toEqual([])
  expect(searchCards(map, { terms: ['ghost'], statuses: [] })).toEqual([])
  expect(searchCards(map, { terms: ['seat'], statuses: ['proto'] }).map((m) => m.card.id)).toEqual(['project'])
})

test('a search under a card reads only that subtree', () => {
  expect(searchCards(map, { terms: ['seat'], statuses: [], under: 'project' }).map((m) => m.card.id)).toEqual(['project'])
})

test('a term that is not a pattern is named', () => {
  expect(termProblem('a(')).toContain('not a pattern')
  expect(termProblem('a+')).toBeUndefined()
})
