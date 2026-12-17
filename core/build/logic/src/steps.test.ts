import { expect, test } from 'bun:test'
import { createStepRegistry, runSteps, type Step } from './steps.ts'

const step = (name: string, rank: number, answer: 'green' | 'red', seen: string[]): Step<null> => ({
  name,
  rank,
  async run() {
    seen.push(name)
    return answer === 'green' ? { result: 'green' } : { result: 'red', failure: `${name} failed`, class: 'code' }
  },
})

test('the registry lists steps by rank, whatever order they registered in, and a step with a name registered again replaces it', () => {
  const registry = createStepRegistry<null>()
  const seen: string[] = []
  registry.register(step('review', 30, 'green', seen))
  registry.register(step('check', 10, 'green', seen))
  registry.register(step('grade', 20, 'green', seen))
  registry.register(step('check', 40, 'green', seen))
  expect(registry.list().map((s) => s.name)).toEqual(['grade', 'review', 'check'])
  registry.register(step('a', 20, 'green', seen))
  expect(
    registry
      .list()
      .map((s) => s.name)
      .slice(0, 2),
  ).toEqual(['a', 'grade'])
})

test('a later step runs only when every earlier one is green', async () => {
  const seen: string[] = []
  const green = await runSteps([step('check', 10, 'green', seen), step('grade', 20, 'green', seen)], null)
  expect(green.red).toBeUndefined()
  expect(green.ran.map((r) => r.name)).toEqual(['check', 'grade'])
  seen.length = 0
  const red = await runSteps([step('check', 10, 'red', seen), step('grade', 20, 'green', seen)], null)
  expect(seen).toEqual(['check'])
  expect(red.red).toEqual({ name: 'check', failure: 'check failed', class: 'code' })
})
