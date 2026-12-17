import { expect, test } from 'bun:test'
import { EVENTS_PATH, fail, ok, OperationError, operationOf, operationPath } from './protocol.ts'

test('an operation has one path under the api prefix and the path names the operation back', () => {
  expect(operationPath('map.show')).toBe('/api/map.show')
  expect(operationOf('/api/map.show')).toBe('map.show')
  expect(operationOf('/api/core.info')).toBe('core.info')
})

test('the event stream path and anything else is not an operation', () => {
  expect(operationOf(EVENTS_PATH)).toBeUndefined()
  expect(operationOf('/')).toBeUndefined()
  expect(operationOf('/api/')).toBeUndefined()
  expect(operationOf('/api/../etc')).toBeUndefined()
  expect(operationOf('/api/Map.Show')).toBeUndefined()
  expect(operationOf('/other/map.show')).toBeUndefined()
})

test('an answer is a result or an error with a code', () => {
  expect(ok(5)).toEqual({ ok: true, result: 5 })
  expect(fail('bad')).toEqual({ ok: false, error: 'bad', code: 'failed' })
  expect(fail('gone', 'not-found')).toEqual({ ok: false, error: 'gone', code: 'not-found' })
})

test('an operation error carries its code, with a default', () => {
  expect(new OperationError('x', 'not-found').code).toBe('not-found')
  expect(new OperationError('x').code).toBe('failed')
  expect(new OperationError('x')).toBeInstanceOf(Error)
})
