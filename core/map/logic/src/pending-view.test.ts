import { expect, test } from 'bun:test'
import { accept, add, event, fold, link } from './events/testkit.ts'
import { cardView } from './card-view.ts'
import { editView, pendingView, removeOffer } from './pending-view.ts'
import type { Card, PendingWords } from './state.ts'

const card = (body: string): Card =>
  fold(add('a', { title: 'Plan writers list decisions', why: 'Because lists help.', body }), accept('a')).cards.get('a') as Card
const words = (fields: Partial<PendingWords>): PendingWords => ({ kind: 'words', reasons: [], ...fields })

test('a changed word in the title and the reason is marked, and the card opens on Changes', () => {
  const view = editView(
    card('One paragraph that stays as it is, word for word.'),
    words({ title: 'Plan writers list their decisions', why: 'Because lists help a lot.' }),
  )
  expect(view.title).toEqual([
    { kind: 'same', text: 'Plan writers list ' },
    { kind: 'add', text: 'their ' },
    { kind: 'same', text: 'decisions' },
  ])
  expect(view.why?.some((seg) => seg.kind === 'add' && seg.text.includes('a lot'))).toBe(true)
  expect(view.body).toBeNull()
  expect(view.after).toMatchObject({ title: 'Plan writers list their decisions', titleChanged: true, whyChanged: true })
  expect(view.reading).toBe('changes')
})

test('a rewrite of every paragraph opens on After, with a bar on each changed block', () => {
  const body = 'First old paragraph here.\n\nSecond old paragraph here.\n\nThird old paragraph here.'
  const ops = [
    { tag: 'elaborated' as const, old: 'First old paragraph here.', new: 'Completely different opening text now.' },
    { tag: 'elaborated' as const, old: 'Second old paragraph here.', new: 'Another unrelated sentence entirely follows.' },
    { tag: 'elaborated' as const, old: 'Third old paragraph here.', new: 'And a last fresh closing remark.' },
  ]
  const view = editView(card(body), words({ ops, body: ops.map((op) => op.new).join('\n\n') }))
  expect(view.reading).toBe('after')
  expect(view.share).toBeGreaterThan(0.5)
  expect(view.after.items).toEqual(ops.map((op) => ({ type: 'block', text: op.new, changed: true })))
  expect(view.body?.map((block) => block.type)).toEqual(['words', 'words', 'words'])
  // The words of a rewritten paragraph show as one struck text and the new text.
  expect(view.body?.[0]).toMatchObject({ type: 'words', segs: [{ kind: 'del', text: 'First old paragraph here.' }, { kind: 'add' }] })
})

test('list items pair one by one, and an item that is only added or removed is marked alone', () => {
  const body = '- one\n- two\n- three'
  const ops = [{ tag: 'elaborated' as const, old: body, new: '- one\n- two changed\n- three\n- four' }]
  const view = editView(card(body), words({ ops, body: ops[0]?.new }))
  const block = view.body?.[0]
  expect(block?.type).toBe('lines')
  if (block?.type !== 'lines') return
  expect(block.lines.map((line) => line.kind)).toEqual(['same', 'changed', 'same', 'added'])
  expect(block.lines[1]?.segs).toEqual([
    { kind: 'same', text: 'two' },
    { kind: 'add', text: ' changed' },
  ])
  const shorter = editView(card(body), words({ ops: [{ tag: 'elaborated', old: body, new: '- one\n- three' }], body: '- one\n- three' }))
  const lines = shorter.body?.[0]
  expect(lines?.type === 'lines' && lines.lines.map((line) => line.kind)).toEqual(['same', 'removed', 'same'])
})

test('a heading and its list pair by shape, and a paragraph that becomes a list is a removed block and an added block', () => {
  const heading = editView(
    card('## Old title'),
    words({ ops: [{ tag: 'elaborated', old: '## Old title', new: '## New title' }], body: '## New title' }),
  )
  expect(heading.body?.[0]).toMatchObject({ type: 'lines', lines: [{ kind: 'changed', lead: '## ' }] })
  const shape = editView(card('Plain words.'), words({ ops: [{ tag: 'elaborated', old: 'Plain words.', new: '- a\n- b' }], body: '- a\n- b' }))
  expect(shape.body).toEqual([
    { type: 'removed', text: 'Plain words.' },
    { type: 'added', text: '- a\n- b' },
  ])
})

test('a run of removed blocks collapses in the After reading, and kept and added blocks keep their place', () => {
  const body = 'Keep.\n\nDrop one.\n\nDrop two.\n\nDrop three.'
  const ops = [
    { tag: 'kept' as const, old: 'Keep.' },
    { tag: 'removed' as const, old: 'Drop one.' },
    { tag: 'removed' as const, old: 'Drop two.' },
    { tag: 'removed' as const, old: 'Drop three.' },
    { tag: 'new' as const, new: 'Fresh.' },
  ]
  const view = editView(card(body), words({ ops, body: 'Keep.\n\nFresh.' }))
  expect(view.after.items).toEqual([
    { type: 'block', text: 'Keep.', changed: false },
    { type: 'removed', blocks: ['Drop one.', 'Drop two.', 'Drop three.'] },
    { type: 'block', text: 'Fresh.', changed: true },
  ])
  expect(view.body?.map((block) => block.type)).toEqual(['kept', 'removed', 'removed', 'removed', 'added'])
})

test('ops that no longer fit the body show as a whole removal and addition', () => {
  const view = editView(card('Now this.'), words({ ops: [{ tag: 'elaborated', old: 'Then that.', new: 'Other.' }], body: 'Other.' }))
  expect(view.body?.map((block) => block.type)).toEqual(['removed', 'added'])
})

test('a proposal that changes only who decides, a waiver or a link reason lists each as a sentence', () => {
  const view = editView(card(''), words({ who: 'me', noBasis: 'No basis.', unchallenged: '', reasons: [{ to: 'b', why: 'It takes b.' }] }))
  expect(view.extras).toEqual([
    'Who decides changes from nobody to me.',
    'The reason for having no basis changes to: No basis..',
    'The statement that no option was weighed changes to: none.',
    'The reason on the link to #b changes to: It takes b.',
  ])
  expect(view.share).toBe(0)
  expect(view.reading).toBe('changes')
})

test('a pending change reads from the folded map: words, a removal with its counts, and nothing', () => {
  const state = fold(
    add('a', { body: 'Old body.' }),
    accept('a'),
    add('b', { parent: 'a' }),
    accept('b'),
    add('c', { parent: 'b' }),
    accept('c'),
    event('map:proposed', { id: 'a', title: 'A new title', ops: [{ tag: 'kept', old: 'Old body.' }] }),
    event('map:removal-proposed', { id: 'b', reparent: true }),
  )
  expect(pendingView(state, state.cards.get('a') as Card)?.kind).toBe('words')
  expect(pendingView(state, state.cards.get('b') as Card)).toEqual({ kind: 'removal', reparent: true, cards: 1, children: 1 })
  expect(pendingView(state, state.cards.get('c') as Card)).toBeNull()
  expect(cardView(state, 'a')?.hero).toMatchObject({ proposed: true, pending: 'words' })
  expect(cardView(state, 'b')?.hero.change).toMatchObject({ kind: 'removal' })
  const withReparent = fold(
    add('a'),
    accept('a'),
    add('b', { parent: 'a' }),
    accept('b'),
    add('c', { parent: 'b' }),
    accept('c'),
    event('map:removal-proposed', { id: 'b', reparent: false }),
  )
  expect(pendingView(withReparent, withReparent.cards.get('b') as Card)).toMatchObject({ reparent: false, cards: 2, children: 0 })
})

test('the remove offer counts the whole subtree and the children, and names the parent', () => {
  const state = fold(
    add('a'),
    accept('a'),
    add('b', { parent: 'a' }),
    accept('b'),
    add('c', { parent: 'b' }),
    accept('c'),
    add('d', { parent: 'b' }),
    accept('d'),
    add('o', { kind: 'option', parent: null, whyNot: 'Lost.' }),
    accept('o'),
    link('o', 'b', 'alternative_to'),
    add('g', { parent: 'a' }),
  )
  expect(removeOffer(state, state.cards.get('b') as Card)).toEqual({ cards: 3, children: 2, parent: { id: 'a', title: 'A' } })
  expect(removeOffer(state, state.cards.get('c') as Card)).toEqual({ cards: 1, children: 0, parent: { id: 'b', title: 'B' } })
  expect(removeOffer(state, state.cards.get('o') as Card)).toEqual({ cards: 0, children: 0, parent: null })
  expect(removeOffer(state, state.cards.get('g') as Card)).toBeNull()
  expect(removeOffer(state, state.cards.get('what') as Card)).toBeNull()
})
