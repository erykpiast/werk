import { expect, test } from 'bun:test'
import { type Client, withPass } from './client.ts'

test('every step that a pass client starts carries the number of the pass, and its other calls are the client it wraps', async () => {
  const started: unknown[][] = []
  const base = {
    stepStart: async (...args: unknown[]) => void started.push(args),
    stepEnd: async () => {},
  } as unknown as Client
  const passClient = withPass(base, 3)
  await passClient.stepStart('w-01.b1.p3.check-lint', 'check', 'make lint', 'w-01.b1.p3')
  await base.stepStart('w-01.b1.steps', 'step-author', 'author', 'w-01.b1')
  expect(started).toEqual([
    ['w-01.b1.p3.check-lint', 'check', 'make lint', 'w-01.b1.p3', 3],
    ['w-01.b1.steps', 'step-author', 'author', 'w-01.b1'],
  ])
  expect(passClient.stepEnd).toBe(base.stepEnd)
})
