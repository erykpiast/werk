import { expect, test } from 'bun:test'
import { argumentProblem, CliError, createVerbRegistry, EXIT, UsageError, type Verb } from './registry.ts'

const verb = (name: string, summary = name): Verb => ({ name, summary, usage: name, run: async () => 0 })

test('a registered verb is found by name and listed in name order', () => {
  const registry = createVerbRegistry()
  registry.register(verb('show'))
  registry.register(verb('serve'))
  expect(registry.get('show')?.name).toBe('show')
  expect(registry.get('nope')).toBeUndefined()
  expect(registry.list().map((v) => v.name)).toEqual(['serve', 'show'])
})

test('a second registration of a name replaces the first', () => {
  const registry = createVerbRegistry()
  registry.register(verb('show', 'old'))
  registry.register(verb('show', 'new'))
  expect(registry.list()).toHaveLength(1)
  expect(registry.get('show')?.summary).toBe('new')
})

test('a failed verb and a wrong call are different errors', () => {
  expect(new CliError('x')).toBeInstanceOf(Error)
  expect(new UsageError('x')).not.toBeInstanceOf(CliError)
})

test('success, a failed verb and a call that cannot be read each have an exit code of their own', () => {
  expect([EXIT.ok, EXIT.failed, EXIT.usage]).toEqual([0, 1, 2])
})

test('a call with too few or too many positional arguments is named', () => {
  expect(argumentProblem({ minArgs: 1, maxArgs: 1 }, [])).toBe('missing argument')
  expect(argumentProblem({ minArgs: 1, maxArgs: 1 }, ['a', 'b'])).toBe('unexpected argument b')
  expect(argumentProblem({}, ['a'])).toBe('unexpected argument a')
  expect(argumentProblem({ minArgs: 1, maxArgs: 2 }, ['a'])).toBeUndefined()
})
