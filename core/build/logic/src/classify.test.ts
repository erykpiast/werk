import { expect, test } from 'bun:test'
import { classifyFailure, factsOfStep, showsExhaustion } from './classify.ts'

test('no fact gives code, and each fact gives its own class', () => {
  expect(classifyFailure({})).toBe('code')
  expect(classifyFailure({ offline: true })).toBe('offline')
  expect(classifyFailure({ infra: true })).toBe('infra')
  expect(classifyFailure({ exhausted: true })).toBe('env')
  expect(classifyFailure({ inherited: true })).toBe('inherited')
  expect(classifyFailure({ elsewhere: true })).toBe('env')
  expect(classifyFailure({ conflict: true })).toBe('conflict')
  expect(classifyFailure({ judgeDefect: true })).toBe('judge-defect')
  expect(classifyFailure({ personGap: true })).toBe('person-gap')
  expect(classifyFailure({ looping: true })).toBe('looping')
  expect(classifyFailure({ judge: true })).toBe('judge')
})

test('the first fact that fits decides, in the order of the failure record', () => {
  expect(classifyFailure({ judge: true, looping: true })).toBe('looping')
  expect(classifyFailure({ looping: true, personGap: true })).toBe('person-gap')
  expect(classifyFailure({ personGap: true, judgeDefect: true })).toBe('judge-defect')
  expect(classifyFailure({ judgeDefect: true, conflict: true })).toBe('conflict')
  expect(classifyFailure({ conflict: true, elsewhere: true })).toBe('env')
  expect(classifyFailure({ elsewhere: true, inherited: true })).toBe('inherited')
  expect(classifyFailure({ inherited: true, exhausted: true })).toBe('env')
  expect(classifyFailure({ exhausted: true, infra: true, judge: true })).toBe('infra')
  expect(classifyFailure({ offline: true, infra: true, exhausted: true, judge: true })).toBe('offline')
})

test('the error texts of an exhausted machine are found, and an ordinary failure is not one', () => {
  for (const text of [
    'spawn failed: EMFILE: too many open files',
    'fatal: cannot allocate memory',
    'write error: No space left on device',
    'listen EADDRINUSE: address already in use :::41000',
    'bash: fork: retry: Resource temporarily unavailable',
    'error: out of memory',
  ])
    expect(showsExhaustion(text)).toBe(true)
  expect(showsExhaustion('expected 3 but got 4')).toBe(false)
})

test('a step names its class, and only a class that is a fact sets one', () => {
  expect(factsOfStep('infra')).toEqual({ infra: true })
  expect(factsOfStep('conflict')).toEqual({ conflict: true })
  expect(factsOfStep('judge-defect')).toEqual({ judgeDefect: true })
  expect(factsOfStep('person-gap')).toEqual({ personGap: true })
  expect(factsOfStep('silent')).toEqual({ silent: true })
  expect(classifyFailure({ silent: true })).toBe('silent')
  expect(factsOfStep('looping')).toEqual({ looping: true })
  expect(factsOfStep('judge')).toEqual({ judge: true })
  expect(factsOfStep('code')).toEqual({})
})
