import { expect, test } from 'bun:test'
import { Refusal } from '../refusal.ts'
import { planStatus } from './status.ts'

test('a status call plans one event and refuses a missing status', () => {
  expect(planStatus({ id: '#x', status: 'decided' }).events).toEqual([{ type: 'map:status-set', id: 'x', status: 'decided' }])
  expect(() => planStatus({ id: 'x', status: '' })).toThrow(Refusal)
})
