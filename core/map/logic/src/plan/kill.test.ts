import { expect, test } from 'bun:test'
import { Refusal } from '../refusal.ts'
import { planKill, planKillState } from './kill.ts'

test('a kill call plans one criterion event, with the sample read as a number and the fallback id cleaned', () => {
  const plan = planKill({ id: '#x', form: 'metric', source: 's', metric: 'm', threshold: 't', window: 'w', minSample: '30', fallback: '#o' })
  expect(plan.events).toEqual([
    {
      type: 'map:kill-added',
      id: 'x',
      form: 'metric',
      source: 's',
      metric: 'm',
      threshold: 't',
      window: 'w',
      minSample: 30,
      text: '',
      reason: '',
      reviewDate: '',
      fallback: 'o',
    },
  ])
  expect(plan.lines).toEqual(['added a metric kill criterion to #x'])
})

test('a kill call with no form is refused, and a clear needs no form', () => {
  expect(() => planKill({ id: 'x' })).toThrow(Refusal)
  expect(planKill({ id: 'x', clear: true }).events).toEqual([{ type: 'map:kill-cleared', id: 'x' }])
  expect(planKill({ id: 'x', form: 'revisit', minSample: '' }).events[0]).toMatchObject({ minSample: 0 })
})

test('a kill-state call reads the number from text', () => {
  expect(planKillState({ id: 'x', n: '2', state: 'fired', detail: 'seen' }).events).toEqual([
    { type: 'map:kill-state-set', id: 'x', n: 2, state: 'fired', detail: 'seen' },
  ])
  expect(planKillState({ id: 'x', n: 1, state: 'monitored' }).events[0]).toMatchObject({ n: 1, detail: '' })
})
