import { expect, test } from 'bun:test'
import type { Rollup } from '@werk/map'
import { renderToStaticMarkup } from 'react-dom/server'
import { barParts, HeaderCounts, RollupPanel } from './counts.tsx'

const rollup: Rollup = { cards: 8, open: 2, proto: 1, decided: 3, postponedCards: 2, postponed: 3, stale: 1, unchallenged: 0 }

test('the header strip shows bare numbers in the order total, dots, rings, and leaves out a zero', () => {
  const html = renderToStaticMarkup(<HeaderCounts rollup={rollup} />)
  const order = ['cards', 'open', 'proto', 'decided', 'stale', 'postponed'].map((key) => html.indexOf(`data-count="${key}"`))
  expect(order.every((at) => at > -1)).toBe(true)
  expect(order).toEqual([...order].sort((a, b) => a - b))
  expect(html).not.toContain('data-count="unchallenged"')
  expect(html).not.toContain('open</')
  expect(html).toContain('title=')
})

test('the unchallenged title gives the ratio to the decided cards', () => {
  const html = renderToStaticMarkup(<HeaderCounts rollup={{ ...rollup, unchallenged: 2 }} />)
  expect(html).toContain('2 of 3 decided cards')
})

test('a card with no children, and no rollup, shows no counts and no bar', () => {
  const leaf = { ...rollup, cards: 1 }
  expect(renderToStaticMarkup(<HeaderCounts rollup={leaf} />)).toBe('')
  expect(renderToStaticMarkup(<HeaderCounts rollup={null} />)).toBe('')
  expect(renderToStaticMarkup(<RollupPanel rollup={leaf} />)).toBe('')
})

test('the card page shows the bar with a hatched postponed part, and the labelled line with a word after every number', () => {
  const html = renderToStaticMarkup(<RollupPanel rollup={rollup} />)
  expect(html).toContain('this card and everything below it')
  expect(html).toContain('8 cards')
  expect(html).toContain('2 open')
  expect(html).toContain('3 postponed')
  expect(html).toContain('1 stale')
  expect(html).toContain('mark-stripes')
  expect(barParts(rollup).map((part) => `${part.key}:${part.share}`)).toEqual(['decided:37.5', 'open:25', 'proto:12.5', 'postponed:25'])
})
