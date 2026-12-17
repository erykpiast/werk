import { expect, test } from 'bun:test'
import { WireError } from './wire-client.ts'
import { CliError, createVerbRegistry, UsageError, type Verb } from './registry.ts'
import { runCli } from './run.ts'

function setup(verbs: Verb[]) {
  const registry = createVerbRegistry()
  for (const verb of verbs) registry.register(verb)
  const out: string[] = []
  const err: string[] = []
  const io = { cwd: '/x', env: {}, out: (t: string) => void out.push(t), err: (t: string) => void err.push(t) }
  return { registry, io, out, err }
}

const echo: Verb = {
  name: 'echo',
  summary: 'Echo',
  usage: 'echo <word> [--loud]',
  flags: { loud: 'boolean' },
  minArgs: 1,
  maxArgs: 1,
  async run(ctx) {
    ctx.out(`${ctx.flags.loud ? ctx.args[0]?.toUpperCase() : ctx.args[0]}\n`)
    return 0
  },
}

test('a call runs its verb with the arguments and flags it was given', async () => {
  const { registry, io, out } = setup([echo])
  expect(await runCli(['echo', 'hi', '--loud'], registry, io)).toBe(0)
  expect(out.join('')).toBe('HI\n')
})

test('no verb, or a help flag, prints the verb list and succeeds', async () => {
  const { registry, io, out } = setup([echo])
  expect(await runCli([], registry, io)).toBe(0)
  expect(await runCli(['--help'], registry, io)).toBe(0)
  expect(await runCli(['-h'], registry, io)).toBe(0)
  expect(out.join('')).toContain('echo <word> [--loud]')
})

test('a call it cannot read is refused with the usage exit code before the verb runs', async () => {
  let ran = false
  const { registry, io, err } = setup([
    {
      ...echo,
      run: async () => {
        ran = true
        return 0
      },
    },
  ])
  expect(await runCli(['nope'], registry, io)).toBe(2)
  expect(await runCli(['echo'], registry, io)).toBe(2)
  expect(await runCli(['echo', 'a', 'b'], registry, io)).toBe(2)
  expect(await runCli(['echo', 'a', '--wrong'], registry, io)).toBe(2)
  expect(ran).toBe(false)
  expect(err.join('')).toContain('no verb nope')
  expect(err.join('')).toContain('usage: werk echo <word>')
  expect(err.join('')).toContain('unexpected argument b')
  expect(err.join('')).toContain('unknown flag --wrong')
})

test('a verb that fails exits with the failed code, apart from the usage code', async () => {
  const fails = (error: Error): Verb => ({ name: 'f', summary: '', usage: 'f', run: async () => Promise.reject(error) })
  for (const error of [new CliError('plain failure'), new WireError('wire failure', 'x')]) {
    const { registry, io, err } = setup([fails(error)])
    expect(await runCli(['f'], registry, io)).toBe(1)
    expect(err.join('')).toBe(`werk: ${error.message}\n`)
  }
  const { registry, io } = setup([fails(new UsageError('bad flag value'))])
  expect(await runCli(['f'], registry, io)).toBe(2)
})

test('an error that is not a failure of the call is not swallowed', async () => {
  const { registry, io } = setup([{ name: 'f', summary: '', usage: 'f', run: async () => Promise.reject(new TypeError('bug')) }])
  await expect(runCli(['f'], registry, io)).rejects.toThrow('bug')
})
