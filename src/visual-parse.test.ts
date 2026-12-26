import { describe, expect, test } from 'bun:test'
import { fold } from './fold.ts'
import type { ParsedTicket } from './ticket.ts'
import type { Event, GraphNode } from './types.ts'
import { cardImages, changedShots, globalCards, UI_PRINCIPLES, visualPrompt } from './visual-parse.ts'

const card = (id: string, body = '', extra: Partial<GraphNode> = {}): GraphNode => ({
  id,
  kind: 'card',
  title: `Title of ${id}`,
  body,
  status: 'decided',
  ...extra,
})

const graph = (events: Array<{ type: string; payload: unknown; actor?: string }>) =>
  fold(events.map((e, i) => ({ seq: i + 1, at: '2026-11-07T10:00:00.000Z', actor: e.actor ?? 'agent', ...e }) as Event))

const added = (id: string, o: { status?: string; body?: string } = {}) => ({
  type: 'node.added',
  payload: { id, kind: 'card', title: id, body: o.body ?? '', status: o.status ?? 'decided', who: 'me', noBasis: true },
})
const refines = (from: string, to: string) => ({ type: 'edge.added', payload: { from, to, type: 'refines' } })

const ticket: ParsedTicket = {
  file: 't.md',
  num: 1,
  title: 'The chat header shows the turn state',
  cites: ['header'],
  blockedBy: [],
  stories: [],
  touches: [],
  whatToBuild: 'Show the state of the turn in the header.',
  acceptance: ['The state shows while a turn runs'],
  checks: [],
  namesFiles: false,
}

describe('cardImages', () => {
  test('finds each image with the paragraphs around it, and without the image text', () => {
    const n = card(
      'k',
      'Intro line.\n\nThe header looks exactly like this:\n![Header](/api/image?name=head.png)\n\nOutro line.\n\n![Plain](/api/image?name=plain.png)',
    )
    expect(cardImages(n)).toEqual([
      { card: 'k', name: 'head.png', alt: 'Header', context: 'Intro line.\nThe header looks exactly like this:\nOutro line.' },
      { card: 'k', name: 'plain.png', alt: 'Plain', context: 'Outro line.' },
    ])
  })

  test('a card with no body has no image, and an image with a bad name is not one', () => {
    expect(cardImages(card('k', undefined))).toEqual([])
    expect(cardImages(card('k', '![x](/api/image?name=../up.png)'))).toEqual([])
  })
})

describe('globalCards', () => {
  test('is the UI principles card and its decided, accepted subtree, the card first', () => {
    const g = graph([
      added(UI_PRINCIPLES),
      added('fits'),
      refines('fits', UI_PRINCIPLES),
      added('deep'),
      refines('deep', 'fits'),
      added('undecided', { status: 'open' }),
      refines('undecided', UI_PRINCIPLES),
      added('other'),
    ])
    expect(globalCards(g).map((n) => n.id)).toEqual([UI_PRINCIPLES, 'fits', 'deep'])
  })

  test('is empty when the map has no UI principles card, or only a proposal of one', () => {
    expect(globalCards(graph([added('other')]))).toEqual([])
    expect(
      globalCards(graph([{ type: 'node.proposed', payload: { id: UI_PRINCIPLES, kind: 'card', title: 'x', status: 'open', who: 'me' } }])),
    ).toEqual([])
  })
})

describe('changedShots', () => {
  test('keeps the new and the changed screens, by name, and drops the unchanged ones', () => {
    expect(changedShots({ 'b.png': '2', 'a.png': '1', 'same.png': 's' }, { 'b.png': 'old', 'same.png': 's', 'gone.png': 'g' })).toEqual([
      'a.png',
      'b.png',
    ])
  })
})

describe('visualPrompt', () => {
  const principles = [card(UI_PRINCIPLES, 'Text never leaves its box.\n\nMatch this density and type:\n![Ref](/api/image?name=ref.png)')]
  const prompt = visualPrompt({
    ticket,
    shots: [
      { name: 'chat.png', path: '/s/chat.png', before: '/m/chat.png' },
      { name: 'new.png', path: '/s/new.png' },
    ],
    principles,
    cards: [
      principles[0],
      card('header', 'The header looks exactly like this:\n![Head](/api/image?name=head.png)'),
      card('base', '![Sketch](/api/image?name=sketch.png)'),
    ],
    attachments: '/att',
  })

  test('names each screenshot, with its main-line screenshot or as a new screen', () => {
    expect(prompt).toContain('- /s/chat.png\n  The same screen on the main line: /m/chat.png')
    expect(prompt).toContain('- /s/new.png\n  A new screen: nothing on the main line to compare with.')
  })

  test('holds the ticket, the principles, and each card image with its text, the cited ones marked', () => {
    expect(prompt).toContain('Ticket: The chat header shows the turn state')
    expect(prompt).toContain('- The state shows while a turn runs')
    expect(prompt).toContain('Text never leaves its box.')
    expect(prompt).toContain(
      `- /att/ref.png (on #${UI_PRINCIPLES}, "Ref")\n  Text around it: Text never leaves its box. / Match this density and type:`,
    )
    expect(prompt).toContain(
      '- /att/head.png (on #header, "Head")\n  Text around it: The header looks exactly like this:\n  (a cited card)',
    )
    expect(prompt).toContain('- /att/sketch.png (on #base, "Sketch")\n  Text around it: (none)')
    // A principles card in the closure is listed once, with the principles.
    expect(prompt.split('/att/ref.png')).toHaveLength(2)
  })

  test('says what makes an image a target, which target wins, and what blocks', () => {
    expect(prompt).toContain('A card image is a target only when the text beside it says what to match')
    expect(prompt).toContain('an image on a cited card wins over an image on a card it depends on')
    expect(prompt).toContain('CRITICAL and HIGH send the change back to the builder')
  })

  test('says so when there are no principles and no images', () => {
    const bare = visualPrompt({ ticket, shots: [], principles: [], cards: [], attachments: '/att' })
    expect(bare).toContain('(none on the map)')
    expect(bare).toContain('Images on the UI principles cards:\n(none)')
    expect(bare).toContain("Images on this ticket's cards:\n(none)")
  })
})
