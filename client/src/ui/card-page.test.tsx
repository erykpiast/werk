import { expect, test } from 'bun:test'
import type { CardView, TileView } from '@werk/map'
import { renderToStaticMarkup } from 'react-dom/server'
import { CardPage } from './card-page.tsx'
import { cardPanels } from './panels.ts'

const tile = (id: string, fields: Partial<TileView> = {}): TileView => ({
  id,
  kind: 'card',
  title: id.toUpperCase(),
  reason: '',
  status: 'open',
  ghost: false,
  stale: false,
  postponed: false,
  paused: false,
  who: null,
  unchallenged: false,
  below: 0,
  evidence: 0,
  ...fields,
})

const card = (fields: Partial<CardView> = {}, hero: Partial<CardView['hero']> = {}): CardView => ({
  hero: {
    ...tile('a', { title: 'A `code` card', reason: 'Why, see #b.', status: 'decided', who: 'you' }),
    body: 'The **body**.',
    proposed: false,
    depth: 1,
    rollup: { cards: 1, open: 1, proto: 0, decided: 0, postponedCards: 0, postponed: 0, stale: 0, unchallenged: 0 },
    ...hero,
  },
  trail: [{ id: 'a', title: 'A' }],
  subcards: [],
  options: [],
  ids: ['a', 'b'],
  ...fields,
})

const html = (view: CardView) => renderToStaticMarkup(<CardPage card={view} view="map" />)

test('the hero opens with the id, kind, status and who label as tags, then the title and the full text', () => {
  const page = html(card())
  expect(page).toContain('data-page="card"')
  for (const tag of ['kind', 'status', 'who']) expect(page).toContain(`data-tag="${tag}"`)
  expect(page).toContain('data-copy-id="a"')
  expect(page).toContain('you decide')
  expect(page).toContain('data-status="decided"')
  expect(page).toContain('<h2')
  expect(page).toContain('A <code>code</code> card')
  expect(page).toContain('href="/map/b"')
  expect(page).toContain('<strong>body</strong>')
  expect(page).not.toContain('data-section')
})

test('the title shrinks with depth to the third level', () => {
  expect(html(card({}, { depth: 0 }))).toContain('<h1')
  expect(html(card({}, { depth: 1 }))).toContain('<h2')
  expect(html(card({}, { depth: 2 }))).toContain('<h3')
  expect(html(card({}, { depth: 9 }))).toContain('<h3')
})

test('each mark is spelled as a word', () => {
  const page = html(card({}, { stale: true, postponed: true, proposed: true, unchallenged: true }))
  for (const word of ['stale', 'postponed', 'proposed', 'no option weighed']) expect(page).toContain(word)
  expect(html(card({}, { paused: true }))).toContain('data-tag="paused"')
  expect(html(card())).not.toContain('data-tag="stale"')
})

test('the tiles follow the hero with the count of real and proposed sub-cards, the proposed ones last', () => {
  const page = html(
    card({
      subcards: [
        tile('x', { title: 'X', reason: 'A [link](https://e.dev) and #b.', below: 2, evidence: 1, who: 'me', unchallenged: true }),
        tile('g', { ghost: true }),
      ],
    }),
  )
  expect(page.indexOf('data-hero')).toBeLessThan(page.indexOf('data-section="subcards"'))
  expect(page).toContain('1 proposed')
  expect(page.indexOf('data-tile="x"')).toBeLessThan(page.indexOf('data-tile="g"'))
  expect(page).toContain('href="/map/x"')
  expect(page).toContain('2 below')
  expect(page).toContain('1 evidence')
  expect(page).toContain('I decide')
  expect(page).toContain('data-mark="unchallenged"')
  // The tile is one link, so nothing inside it links.
  const tileHtml = page.slice(page.indexOf('data-tile="x"'), page.indexOf('</a>', page.indexOf('data-tile="x"')))
  expect(tileHtml.match(/<a /g)).toBeNull()
  expect(tileHtml).toContain('A link and')
  expect(page).toContain('data-ghost')
  expect(page).toContain('data-tag="proposed"')
})

test('a stale tile is tinted and keeps its icon, and a postponed or paused tile gets stripes', () => {
  const page = html(card({ subcards: [tile('s', { stale: true, status: 'decided' }), tile('p', { postponed: true }), tile('q', { paused: true })] }))
  const of = (id: string) => page.slice(page.indexOf(`data-tile="${id}"`), page.indexOf('</a>', page.indexOf(`data-tile="${id}"`)))
  expect(of('s')).toContain('bg-stale/10')
  expect(of('s')).toContain('data-status="decided"')
  expect(of('p')).toContain('mark-stripes')
  expect(of('p')).toContain('postponed')
  expect(of('q')).toContain('mark-stripes')
  expect(of('q')).toContain('paused')
})

test('options use the same tile under their own heading, with an icon of their kind', () => {
  const page = html(card({ options: [tile('o', { kind: 'option', reason: 'It lost.' })] }))
  expect(page).toContain('data-section="options"')
  expect(page).toContain('data-kind="option"')
  expect(page).toContain('It lost.')
})

test('a panel that a later part registers shows in its slot with no edit of the page', () => {
  cardPanels.register({ id: 'test-action', slot: 'action', order: 1, render: () => <span data-extra="action">act</span> })
  cardPanels.register({ id: 'test-section', slot: 'section', order: 99, render: () => <p data-extra="section">sec</p> })
  const page = html(card({ subcards: [tile('x')] }))
  expect(page).toContain('data-extra="action"')
  expect(page.indexOf('data-extra="action"')).toBeLessThan(page.indexOf('data-row="tags"'))
  expect(page.indexOf('data-section="subcards"')).toBeLessThan(page.indexOf('data-extra="section"'))
})

test('a card with children shows the rollup bar and the labelled line under the body, and a leaf shows neither', () => {
  const withKids = html(card({}, { rollup: { cards: 3, open: 1, proto: 0, decided: 2, postponedCards: 0, postponed: 0, stale: 0, unchallenged: 0 } }))
  expect(withKids.indexOf('data-text="body"')).toBeLessThan(withKids.indexOf('data-bar'))
  expect(withKids).toContain('this card and everything below it')
  expect(withKids).toContain('2 decided')
  expect(html(card())).not.toContain('data-bar')
})
