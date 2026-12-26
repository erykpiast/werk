// #chat-approval: the list of what agents wait for, as the pane orders and draws it. A wrong
// filter would hide a request quietly, so this is pure code under the 90% gate.
import { describe, expect, test } from 'bun:test'
import { answerMessage, answerPicks, cardOf, convoName, listFor, requestHTML, sinceText, subagentName } from '../web/waiting.js'

const ask = (id: string, convo: string, at: string, more: object = {}) => ({
  id,
  convo,
  at,
  tool: 'Bash',
  label: 'curl <x>',
  input: {},
  ...more,
})

describe('which requests a tab lists', () => {
  const all = [
    ask('2', 'map-manager', '2026-12-26T10:02:00Z'),
    ask('1', 'assistant', '2026-12-26T10:01:00Z'),
    ask('3', 'auth', '2026-12-26T10:03:00Z'),
  ]

  test('the assistant tab lists every conversation, the oldest first', () => {
    expect(listFor(all, 'assistant', 'assistant').map((a: { id: string }) => a.id)).toEqual(['1', '2', '3'])
  })

  test('another tab lists its own', () => {
    expect(listFor(all, 'auth', 'assistant').map((a: { id: string }) => a.id)).toEqual(['3'])
  })

  test('a request with no conversation is of main', () => {
    expect(listFor([{ id: '1' }], 'main', 'assistant')).toHaveLength(1)
  })
})

describe('who asks and since when', () => {
  test('names each conversation as the person knows it', () => {
    expect([
      convoName('assistant', 'assistant'),
      convoName('main', 'main'),
      convoName('map-manager', 'map-manager'),
      convoName('x-2', 'x'),
    ]).toEqual(['assistant', 'main', 'map manager', '#x'])
  })

  test('names the subagent by its task, also when the task is unknown', () => {
    expect(subagentName({ agent: { id: 'a', name: '[t4] merge' } })).toBe('subagent [t4] merge')
    expect(subagentName({ agent: { id: 'a', name: '' } })).toBe('a subagent')
    expect(subagentName({})).toBe('')
  })

  test('gives the clock time and how long the wait is', () => {
    const at = new Date(2026, 11, 26, 9, 5).toISOString()
    const after = (minutes: number) => sinceText(at, Date.parse(at) + minutes * 60_000)
    expect([after(0), after(3), after(135)]).toEqual(['since 09:05 · under 1 min', 'since 09:05 · 3 min', 'since 09:05 · 2 h 15 min'])
    expect([sinceText('', 0), sinceText('not a time', 0)]).toEqual(['', ''])
  })
})

describe('the card of a request', () => {
  test('draws the card it carries, with the text escaped', () => {
    const html = requestHTML(
      ask('1', 'map-manager', 'now', {
        reason: 'rule',
        agent: { id: 'a', name: '<b>task' },
        card: { subject: 'probe', says: 'asks <for> input.', detail: 'a & b', buttons: [{ answer: 'deny', text: 'Refuse', look: 'deny' }] },
      }),
      { name: 'map manager', away: true },
    )
    expect(html).toContain('data-go="map-manager">map manager</button>')
    expect(html).toContain('subagent &lt;b&gt;task')
    expect(html).toContain('<b>probe</b> asks &lt;for&gt; input.')
    expect(html).toContain('a &amp; b')
    expect(html).toContain('data-answer="deny" class="deny">Refuse')
    expect(html).toContain('<code>rule</code>')
  })

  test('draws a form with its picks, and a typed answer in the text field', () => {
    const questions = [
      { question: 'Which?', options: [{ label: 'A', description: 'first' }] },
      { question: 'Why?', options: [] },
    ]
    const html = requestHTML(ask('1', 'auth', 'now', { card: { says: 'Asks a question.', questions, buttons: [] } }), {
      name: '#auth',
      picks: new Map([
        [0, new Set(['A'])],
        [1, new Set(['because'])],
      ]),
    })
    expect(html).toContain('<b>#auth</b>')
    expect(html).toContain('ask qa')
    expect(html).toContain('ask-opt-row selected')
    expect(html).toContain('first')
    expect(html).toContain('placeholder="Type your answer" value="because"')
    expect(answerMessage(questions, new Map([[0, new Set(['A'])]]))).toBe('For "Which?": A\nFor "Why?": (no answer picked)')
    expect(answerPicks(questions, new Map([[1, new Set(['x'])]]))).toEqual([[], ['x']])
  })

  test('a request of an older agent, with no card, still gets one', () => {
    const always = { label: 'Bash(curl)', updates: [] }
    expect(cardOf(ask('1', 'main', 'now', { always })).buttons.map((b: { answer: string }) => b.answer)).toEqual([
      'allow',
      'always',
      'deny',
    ])
    expect(cardOf(ask('1', 'main', 'now')).buttons.map((b: { answer: string }) => b.answer)).toEqual(['allow', 'deny'])
    const questions = [{ question: 'Which?' }]
    expect(cardOf(ask('1', 'main', 'now', { tool: 'AskUserQuestion', input: { questions } })).questions).toEqual(questions)
  })

  test('a button shows its code and its hover text', () => {
    const card = { says: 'x', buttons: [{ answer: 'always', text: 'Always allow', code: 'Bash(a)', hint: 'Stops asking' }] }
    expect(requestHTML(ask('1', 'main', 'now', { card }), { name: 'main' })).toContain(
      'data-answer="always" title="Stops asking">Always allow <code>Bash(a)</code>',
    )
  })
})
