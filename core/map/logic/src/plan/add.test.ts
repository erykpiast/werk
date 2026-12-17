import { expect, test } from 'bun:test'
import { planAdd } from './add.ts'

test('an add proposes the node and prints that it is proposed', () => {
  const plan = planAdd({ id: '#x', title: '#Title with a hash', why: 'Because.', parent: '#how' })
  expect(plan.events).toEqual([
    {
      type: 'map:node-added',
      id: 'x',
      kind: 'card',
      title: '#Title with a hash',
      why: 'Because.',
      body: '',
      status: 'open',
      who: null,
      parent: 'how',
      whyNot: '',
      url: '',
      finding: '',
      noBasis: '',
      unchallenged: '',
      obligation: '',
    },
  ])
  expect(plan.lines[0]).toBe('proposed #x (card) — #Title with a hash')
})

test('a card with no parent goes under the first top card, in the same event', () => {
  expect(planAdd({ id: 'x', title: 'X' }).events[0]?.parent).toBe('what')
})

test('an option or a source takes the parent the call gave, which is none unless the call asks for one', () => {
  expect(planAdd({ id: 'o', title: 'O', kind: 'option', whyNot: 'Lost.' }).events[0]).toMatchObject({ kind: 'option', parent: null, whyNot: 'Lost.' })
  expect(planAdd({ id: 's', title: 'S', kind: 'source', parent: 'what' }).events[0]?.parent).toBe('what')
})

test('an add with no id is refused', () => {
  expect(() => planAdd({ id: '', title: 'X' })).toThrow('an add needs an id')
})
