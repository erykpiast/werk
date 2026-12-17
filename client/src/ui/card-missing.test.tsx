import { expect, test } from 'bun:test'
import type { IndexNode } from '@werk/map'
import { renderToStaticMarkup } from 'react-dom/server'
import { CardMissing, dayOf } from './card-missing.tsx'

const near = (id: string, title: string): IndexNode => ({
  id,
  kind: 'card',
  title,
  reason: '',
  status: 'open',
  stale: false,
  postponed: false,
  parent: null,
})

test('a removed card shows its last title struck through and greyed, the removal date and the restore hint', () => {
  const html = renderToStaticMarkup(
    <CardMissing missing={{ kind: 'removed', id: 'pay-retry', title: 'Retry a `payment`', at: '2026-11-03T10:00:00Z' }} view="map" />,
  )
  expect(html).toContain('data-missing="removed"')
  expect(html).toMatch(/<h1[^>]*line-through[^>]*text-muted-foreground|<h1[^>]*text-muted-foreground[^>]*line-through/)
  expect(html).toContain('Retry a <code>payment</code>')
  expect(html).toContain('Removed from the map')
  expect(html).toContain('<time dateTime="2026-11-03T10:00:00Z">3 Nov 2026</time>')
  expect(html).toContain('A restore puts the card back')
})

test('a removed card with no date says only that it was removed', () => {
  const html = renderToStaticMarkup(<CardMissing missing={{ kind: 'removed', id: 'x', title: 'X', at: '' }} view="map" />)
  expect(html).toContain('Removed from the map</p>')
  expect(html).not.toContain('<time')
})

test('an unknown id says there is no such card and links the nearest cards', () => {
  const html = renderToStaticMarkup(
    <CardMissing missing={{ kind: 'unknown', id: 'pay-retri', nearest: [near('pay-retries', 'Retries'), near('pay-retry', 'Retry')] }} view="map" />,
  )
  expect(html).toContain('data-missing="unknown"')
  expect(html).toContain('No card #pay-retri')
  expect(html).toContain('href="/map/pay-retries"')
  expect(html).toContain('href="/map/pay-retry"')
  expect(html.indexOf('pay-retries')).toBeLessThan(html.indexOf('>#pay-retry<'))
})

test('an unknown id in a map with no card to suggest still says so', () => {
  const html = renderToStaticMarkup(<CardMissing missing={{ kind: 'unknown', id: 'x', nearest: [] }} view="map" />)
  expect(html).toContain('No card #x')
  expect(html).not.toContain('data-nearest')
})

test('a day is written as the day, the month name and the year, and text that is no date stays as it is', () => {
  expect(dayOf('2026-01-01T00:00:00Z')).toBe('1 Jan 2026')
  expect(dayOf('2026-12-31')).toBe('31 Dec 2026')
  expect(dayOf('later')).toBe('later')
})
