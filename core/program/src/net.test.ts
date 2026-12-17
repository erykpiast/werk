import { expect, test } from 'bun:test'
import { isLoopbackHost, portCandidates, wholeNumber } from './net.ts'

test('only a name of this machine is a loopback Host', () => {
  for (const host of ['localhost', 'localhost:4100', '127.0.0.1:4100', '127.0.0.1', '[::1]:80', '[::1]']) expect(isLoopbackHost(host)).toBe(true)
  for (const host of [null, '', 'evil.example', 'evil.example:80', '127.0.0.1.evil.example', 'localhost.evil.example:1'])
    expect(isLoopbackHost(host)).toBe(false)
})

test('a port the person asked for is the only candidate', () => {
  expect(portCandidates({ port: 8080, first: 1, last: 5 })).toEqual([8080])
})

test('a range gives every port once, from the chosen start and wrapping around', () => {
  expect(portCandidates({ first: 10, last: 13, start: 0 })).toEqual([10, 11, 12, 13])
  expect(portCandidates({ first: 10, last: 13, start: 2 })).toEqual([12, 13, 10, 11])
  expect(portCandidates({ first: 10, last: 13, start: 6 })).toEqual([12, 13, 10, 11])
  expect(portCandidates({ first: 10, last: 13, start: -1 })).toEqual([13, 10, 11, 12])
  expect(portCandidates({ first: 10, last: 10 })).toEqual([10])
})

test('with no port and no usable range the system picks any free port', () => {
  expect(portCandidates({})).toEqual([0])
  expect(portCandidates({ first: 10 })).toEqual([0])
  expect(portCandidates({ first: 13, last: 10 })).toEqual([0])
  expect(portCandidates({ first: 1.5, last: 4 })).toEqual([0])
})

test('a whole number is read from text and nothing else is', () => {
  expect(wholeNumber('4100')).toBe(4100)
  expect(wholeNumber(' 7 ')).toBe(7)
  expect(wholeNumber('4x')).toBeUndefined()
  expect(wholeNumber('-1')).toBeUndefined()
  expect(wholeNumber(true)).toBeUndefined()
  expect(wholeNumber(undefined)).toBeUndefined()
})
