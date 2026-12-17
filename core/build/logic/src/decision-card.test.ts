import { expect, test } from 'bun:test'
import type { Decision } from '@werk/board'
import { decisionCardSteps, optionId } from './decision-card.ts'

const decision: Decision = {
  id: 'w-01-d1',
  ticket: 'w/01',
  run: 'w.r1',
  obligation: 'o',
  question: 'q',
  options: [
    { label: 'Two routes', why: 'narrow' },
    { label: 'One route', why: 'too broad' },
    { label: 'No route', why: '' },
  ],
  chosen: 0,
  rule: 'The page writes only an accept and a removal.',
  why: 'Narrow routes keep the page small.',
  review: 'A third write is needed',
  card: 'page',
  basis: [{ card: 'log', reason: 'the page reads the log' }],
}

test('a decision becomes a card that is decided by the person, with its rule as title, its place under the card it refines and its review condition as kill criterion', () => {
  const steps = decisionCardSteps(decision)
  expect(steps[0]).toEqual({
    op: 'add',
    id: 'w-01-d1',
    kind: 'card',
    title: 'The page writes only an accept and a removal.',
    why: 'Narrow routes keep the page small.',
    parent: 'page',
    who: 'you',
  })
  expect(steps.at(-2)).toEqual({ op: 'kill', id: 'w-01-d1', text: 'A third write is needed' })
  expect(steps.at(-1)).toEqual({ op: 'status', id: 'w-01-d1', status: 'decided' })
  expect(steps).toContainEqual({ op: 'link', from: 'w-01-d1', to: 'log', type: 'depends_on', why: 'the page reads the log' })
})

test('every option but the chosen one is a rejected option, found by its place and never by its words', () => {
  const steps = decisionCardSteps(decision)
  const options = steps.filter((step) => step.op === 'add' && step.kind === 'option')
  expect(options.map((o) => o.op === 'add' && o.id)).toEqual([optionId('w-01-d1', 1), optionId('w-01-d1', 2)])
  expect(options.map((o) => o.op === 'add' && o.whyNot)).toEqual(['too broad', 'No route'])
  expect(steps.filter((step) => step.op === 'link' && step.type === 'alternative_to')).toHaveLength(2)
  // The chosen option may sit anywhere in the list, and a label that repeats another does not confuse the place.
  const last = decisionCardSteps({
    ...decision,
    options: [
      { label: 'X', why: 'a' },
      { label: 'X', why: 'b' },
    ],
    chosen: 1,
  })
  const only = last.filter((step) => step.op === 'add' && step.kind === 'option')
  expect(only).toEqual([{ op: 'add', id: 'w-01-d1:opt0', kind: 'option', title: 'X', whyNot: 'a' }])
})

test('the card carries the statement of a one-option decision as the builder wrote it, and none otherwise', () => {
  const one: Decision = { ...decision, options: [{ label: 'Cap at 5', why: '' }], chosen: 0, unchallenged: 'no other cap was weighed' }
  const [add] = decisionCardSteps(one)
  expect(add).toMatchObject({ unchallenged: 'no other cap was weighed' })
  expect(decisionCardSteps(one).filter((step) => step.op === 'add' && step.kind === 'option')).toEqual([])
  expect(decisionCardSteps(decision)[0]).not.toHaveProperty('unchallenged')
})
