import { expect, test } from 'bun:test'
import type { CardView, PendingView } from '@werk/map'
import { renderToStaticMarkup } from 'react-dom/server'
import { CardPage } from './card-page.tsx'
import { Tile } from './tile.tsx'

const rollup = { cards: 1, open: 1, proto: 0, decided: 0, postponedCards: 0, postponed: 0, stale: 0, unchallenged: 0 }
const view = (change: PendingView | null, remove: CardView['hero']['remove'] = null, hero: Partial<CardView['hero']> = {}): CardView => ({
  hero: {
    id: 'a',
    kind: 'card',
    title: 'Plan writers list decisions',
    reason: 'The old reason.',
    status: 'open',
    ghost: false,
    pending: change?.kind ?? null,
    stale: false,
    postponed: false,
    paused: false,
    who: null,
    unchallenged: false,
    below: 0,
    evidence: 0,
    body: 'The old body.',
    proposed: change !== null,
    change,
    remove,
    depth: 1,
    rollup,
    ...hero,
  },
  trail: [{ id: 'a', title: 'A' }],
  subcards: [],
  options: [],
  ids: ['a'],
  sections: { kills: [], links: [], targets: [], stale: [], paused: [], notes: [] },
})
const page = (card: CardView) => renderToStaticMarkup(<CardPage card={card} view="map" />)

const edit = (reading: 'after' | 'changes'): PendingView => ({
  kind: 'words',
  title: [
    { kind: 'same', text: 'Plan writers list ' },
    { kind: 'add', text: 'their ' },
    { kind: 'same', text: 'decisions' },
  ],
  why: null,
  body: [
    { type: 'kept', text: 'Kept block.' },
    {
      type: 'words',
      segs: [
        { kind: 'del', text: 'Old words.' },
        { kind: 'add', text: 'New words.' },
      ],
    },
    {
      type: 'lines',
      lines: [
        { kind: 'same', lead: '- ', segs: [{ kind: 'same', text: 'one' }] },
        { kind: 'added', lead: '- ', segs: [{ kind: 'add', text: 'two' }] },
        { kind: 'changed', lead: '2. ', segs: [{ kind: 'same', text: 'x' }] },
        { kind: 'removed', lead: '## ', segs: [{ kind: 'del', text: 'Gone' }] },
      ],
    },
    { type: 'added', text: 'An added block.' },
    { type: 'removed', text: 'A removed block.' },
  ],
  after: {
    title: 'Plan writers list their decisions',
    titleChanged: true,
    why: 'The old reason.',
    whyChanged: false,
    items: [
      { type: 'block', text: 'Kept block.', changed: false },
      { type: 'block', text: 'New words.', changed: true },
      { type: 'removed', blocks: ['A removed block.', 'Another.'] },
      { type: 'removed', blocks: ['Only one.'] },
    ],
  },
  extras: ['Who decides changes from nobody to me.'],
  share: reading === 'after' ? 0.8 : 0.1,
  reading,
})

test('a pending edit has a switch of three readings, and the card opens on the reading that the proposal names', () => {
  for (const reading of ['after', 'changes'] as const) {
    const html = page(view(edit(reading)))
    expect(html).toContain(`data-reading="${reading}"`)
    expect(html).toContain('data-pending="words"')
    for (const pick of ['before', 'changes', 'after']) expect(html).toContain(`data-reading-pick="${pick}"`)
    expect(html).toContain('data-reading-panel="before"')
    expect(html).toContain('data-accept="a"')
  }
})

test('the Before reading is the card as it is now, and the Changes reading marks added text blue and removed text blue and struck', () => {
  const html = page(view(edit('changes')))
  expect(html).toContain('The old body.')
  expect(html).toContain('<ins data-mark="added" class="bg-proposed/20 text-foreground no-underline">their </ins>')
  expect(html).toContain('<del data-mark="removed" class="bg-proposed/20 text-foreground line-through">Old words.</del>')
  expect(html).toContain('data-block="lines"')
  expect(html).toContain('data-line="added"')
  expect(html).toContain('data-block="added"')
  expect(html).toContain('data-block="removed"')
  expect(html).toContain('Who decides changes from nobody to me.')
})

test('the After reading is plain text with a bar on each changed block, and a run of removed blocks collapses into one line', () => {
  const html = page(view(edit('after')))
  expect(html.match(/data-block="after" data-bar=""/g)).toHaveLength(1)
  expect(html).toContain('data-block="after" class=""><div class="markdown"><p>Kept block.')
  expect(html).toContain('2 blocks removed')
  expect(html).toContain('1 block removed')
  expect(html).toContain('<details data-removed-run="" class="text-muted-foreground">')
})

test('an edit of the title alone has its own bar in the After reading, and a plain reason in Changes', () => {
  const html = page(view(edit('changes')))
  expect(html).toContain('data-bar=""')
  expect(html).toContain('The old reason.')
})

test('a pending removal is red with a red accept and no switch, and says what the accept takes', () => {
  const html = page(view({ kind: 'removal', reparent: false, cards: 3, children: 0 }))
  expect(html).toContain('data-pending="removal"')
  expect(html).toContain('border-stale')
  expect(html).toContain('bg-stale text-background')
  expect(html).not.toContain('data-switch')
  expect(html).toContain('with 2 more cards below it')
  expect(page(view({ kind: 'removal', reparent: false, cards: 2, children: 0 }))).toContain('with 1 more card below it')
  expect(page(view({ kind: 'removal', reparent: true, cards: 1, children: 2 }))).toContain('moves its 2 children up to its parent')
  expect(page(view({ kind: 'removal', reparent: true, cards: 1, children: 1 }))).toContain('moves its 1 child up to its parent')
  expect(page(view({ kind: 'removal', reparent: true, cards: 1, children: 0 }))).not.toContain('moves its')
})

test('a card with no pending change has no ✓ and no switch, and a real card has the ✕', () => {
  const html = page(view(null, { cards: 1, children: 0, parent: { id: 'p', title: 'P' } }))
  expect(html).not.toContain('data-accept')
  expect(html).not.toContain('data-switch')
  expect(html).toContain('data-remove-open="a"')
  expect(page(view(null))).not.toContain('data-remove-open')
})

test('the confirmation of a card with no children is one plain question', () => {
  const html = page(view(null, { cards: 1, children: 0, parent: { id: 'p', title: 'P' } }))
  expect(html).toContain('data-confirm="remove"')
  expect(html).toContain('Remove <code>#a</code>?')
  expect(html).toContain('data-remove-do="subtree"')
  expect(html).not.toContain('data-remove-do="reparent"')
  expect(html).toContain('data-remove-cancel')
})

test('the confirmation of a card with children offers both answers with their counts, naming the parent, or the subtree alone with no parent', () => {
  const html = page(view(null, { cards: 4, children: 2, parent: { id: 'p', title: 'P' } }))
  expect(html).toContain('has 2 children')
  expect(html).toContain('Remove it with its whole subtree (4 cards)')
  expect(html).toContain('move its 2 children up to #p')
  const orphan = page(view(null, { cards: 2, children: 1, parent: null }))
  expect(orphan).toContain('has 1 child')
  expect(orphan).toContain('whole subtree (2 cards)')
  expect(orphan).not.toContain('data-remove-do="reparent"')
  expect(page(view(null, { cards: 1, children: 1, parent: null }))).toContain('whole subtree (1 card)')
})

const ghost = {
  id: 'g',
  kind: 'card',
  title: 'G',
  reason: '',
  status: 'open',
  ghost: true,
  pending: null,
  stale: false,
  postponed: false,
  paused: false,
  who: null,
  unchallenged: false,
  below: 0,
  evidence: 0,
} as const

test('the tile of a proposed card has a ✓ beside its link, and a tile with a pending change has the badge and no ✓', () => {
  const html = renderToStaticMarkup(<Tile tile={ghost} ids={new Set()} view="map" />)
  expect(html).toContain('data-tile-wrap="g"')
  expect(html).toContain('data-accept="g"')
  expect(html).toContain('border-proposed bg-proposed/10')
  const link = /<a [^>]*>[\s\S]*<\/a>/.exec(html)?.[0] ?? ''
  expect(link).not.toContain('data-accept')
  const edited = renderToStaticMarkup(<Tile tile={{ ...ghost, ghost: false, pending: 'words' }} ids={new Set()} view="map" />)
  expect(edited).toContain('data-tag="proposed"')
  expect(edited).toContain('border-proposed')
  expect(edited).not.toContain('data-accept')
  const removing = renderToStaticMarkup(<Tile tile={{ ...ghost, ghost: false, pending: 'removal' }} ids={new Set()} view="map" />)
  expect(removing).toContain('border-stale bg-stale/10')
  expect(removing).toContain('border-stale text-stale')
})
