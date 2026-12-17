import { expect, test } from 'bun:test'
import type { CardView, KillRow, TileView } from '@werk/map'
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
  pending: null,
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
    change: null,
    remove: null,
    depth: 1,
    rollup: { cards: 1, open: 1, proto: 0, decided: 0, postponedCards: 0, postponed: 0, stale: 0, unchallenged: 0 },
    ...hero,
  },
  trail: [{ id: 'a', title: 'A' }],
  subcards: [],
  options: [],
  ids: ['a', 'b'],
  sections: { kills: [], links: [], targets: [], stale: [], paused: [], notes: [] },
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
  expect(page).not.toContain('data-section="subcards"')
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

test('a stale card that a reviewer reads shows an under-review tag with a turning ring in the stale colour, and a tile shows none', () => {
  const page = html(card({ subcards: [tile('s', { stale: true, status: 'decided' })] }, { stale: true, reviewing: true }))
  const tag = page.slice(page.indexOf('data-tag="under-review"'), page.indexOf('</span></span>', page.indexOf('data-tag="under-review"')))
  expect(tag).toContain('under review')
  expect(tag).toContain('data-review-ring')
  expect(tag).toContain('animate-spin')
  expect(tag).toContain('text-stale')
  expect(page.indexOf('data-tag="stale"')).toBeLessThan(page.indexOf('data-tag="under-review"'))
  expect(page.match(/data-tag="under-review"/g)).toHaveLength(1)
  expect(html(card({}, { stale: true }))).not.toContain('under-review')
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

const killRow = (n: number, fields: Partial<KillRow['criterion']> = {}): KillRow => ({
  n,
  criterion: {
    form: 'revisit',
    source: '',
    metric: '',
    threshold: '',
    window: '',
    minSample: 0,
    text: '',
    reason: '',
    reviewDate: '',
    fallback: '',
    state: null,
    detail: '',
    ...fields,
  },
  fallback: null,
})
const sections = (fields: Partial<CardView['sections']>): CardView['sections'] => ({
  kills: [],
  links: [],
  targets: [],
  stale: [],
  paused: [],
  notes: [],
  ...fields,
})

test('two kill criteria show as two rows in recorded order after the hero, and a row offers no click', () => {
  const page = html(
    card({
      sections: sections({
        kills: [
          killRow(1, { form: 'metric', source: 'billing', metric: 'churn', threshold: '5%', window: '30 days', minSample: 100, state: 'monitored' }),
          { ...killRow(2, { form: 'manual', text: 'Try it.', state: 'fired', detail: 'Fired on day 3.' }), fallback: { id: 'o', title: 'Other' } },
        ],
      }),
      subcards: [tile('x')],
    }),
  )
  expect(page.indexOf('data-hero')).toBeLessThan(page.indexOf('data-kill="1"'))
  expect(page.indexOf('data-kill="1"')).toBeLessThan(page.indexOf('data-kill="2"'))
  expect(page.indexOf('data-kill="2"')).toBeLessThan(page.indexOf('data-section="subcards"'))
  expect(page).toContain('churn from billing')
  expect(page).toContain('Fired on day 3.')
  expect(page).toContain('href="/map/o"')
  const rows = page.slice(page.indexOf('data-kill="1"'), page.indexOf('</ul>', page.indexOf('data-kill="1"')))
  expect(rows.match(/<button/g)).toBeNull()
  expect(rows.match(/<a /g)?.length).toBe(1)
})

test('a decided card with no criterion says nothing marks when to revisit it, and an open one shows a dashed row', () => {
  expect(html(card())).toContain('Nothing marks when to revisit')
  const open = html(card({}, { status: 'open' }))
  expect(open).toContain('No kill criterion is recorded yet.')
  expect(open).toContain('border-dashed')
})

test('a Depends on row shows the id, the title and the reason, a held link is pending, and an empty list is left out', () => {
  const page = html(
    card({
      sections: sections({
        links: [
          { name: 'depends_on', rows: [{ id: 's', title: 'We bill per seat', reason: 'Counts seats', text: '', held: false }] },
          { name: 'cited_by', rows: [{ id: 'c', title: 'C', reason: '', text: 'Found text', held: true }] },
        ],
      }),
    }),
  )
  expect(page).toContain('Depends on')
  expect(page).toContain('#s')
  expect(page).toContain('We bill per seat')
  expect(page).toContain('Counts seats')
  expect(page).toContain('Found text')
  expect(page).toContain('data-tag="pending"')
  expect(page).not.toContain('data-links="refines"')
  expect(page.indexOf('data-links="depends_on"')).toBeLessThan(page.indexOf('data-links="cited_by"'))
})

test('a stale card prints its trace with the changed card, the reason and the link, before the depends_on lists', () => {
  const page = html(
    card({
      sections: sections({
        links: [{ name: 'depends_on', rows: [{ id: 'x', title: 'X', reason: 'Takes X', text: '', held: false }] }],
        stale: [
          {
            origin: 'x',
            kind: 'invalidated',
            why: 'Charging moves to usage.',
            at: '2026-10-10T00:00:00Z',
            line: 5,
            link: 'depends_on',
            linkWhy: 'Takes X',
          },
        ],
        paused: [{ origin: 'p', why: 'Later.', at: '2026-10-11T00:00:00Z', via: ['q', 'r'], last: 'depends_on' }],
        targets: [{ target: 'x', title: 'X', kind: 'invalidated', why: 'It was wrong.', at: '2026-10-10T00:00:00Z' }],
      }),
    }),
  )
  expect(page).toContain('STALE from #x, invalidated, 2026-10-10')
  expect(page).toContain('Charging moves to usage.')
  expect(page).toContain('a -&gt; x: Takes X')
  expect(page).toContain('PAUSED from #p, postponed, 2026-10-11')
  expect(page).toContain('via q, r (nearest to p first)')
  expect(page).toContain('last hop: depends_on')
  expect(page).toContain('reopened as invalidated')
  expect(page.indexOf('data-trace="stale"')).toBeLessThan(page.indexOf('data-links="depends_on"'))
})

test('the notes end the page, with a marker after the notes about earlier words', () => {
  const page = html(
    card({
      subcards: [tile('x')],
      sections: sections({
        notes: [
          { text: 'Old note.', actor: 'me', earlier: true, line: 3 },
          { text: 'New note.', actor: 'you', earlier: false, line: 4 },
        ],
      }),
    }),
  )
  expect(page.indexOf('data-section="subcards"')).toBeLessThan(page.indexOf('data-section="notes"'))
  expect(page.indexOf('Old note.')).toBeLessThan(page.indexOf('data-note-marker'))
  expect(page.indexOf('data-note-marker')).toBeLessThan(page.indexOf('New note.'))
})

test('a top card with no sub-cards shows the empty panel with a button that carries the starter message', () => {
  const page = html(card({}, { depth: 0 }))
  expect(page).toContain('data-section="empty"')
  expect(page).toContain('Nothing under this card yet')
  expect(page).toContain('data-compose="Propose the first decisions under this card"')
  expect(page).toContain('>Propose the first decisions under this card</button>')
  expect(page).not.toContain('data-section="subcards"')
})

test('a deeper card with no children, a top card with sub-cards and a top option have no empty panel', () => {
  expect(html(card({}, { depth: 1 }))).not.toContain('data-section="empty"')
  expect(html(card({ subcards: [tile('kid')] }, { depth: 0 }))).not.toContain('data-section="empty"')
  expect(html(card({}, { depth: 0, kind: 'option' }))).not.toContain('data-section="empty"')
})

test('a top card whose only sub-card is a proposed one has sub-cards, so no empty panel', () => {
  const page = html(card({ subcards: [tile('kid', { ghost: true })] }, { depth: 0 }))
  expect(page).toContain('data-section="subcards"')
  expect(page).not.toContain('data-section="empty"')
})
