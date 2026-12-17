import { expect, test } from 'bun:test'
import { parseArgs } from './args.ts'

const spec = { port: 'string', quiet: 'boolean' } as const

test('positional arguments and flags are read apart', () => {
  expect(parseArgs(['a', '--port', '80', 'b', '--quiet'], spec)).toEqual({ ok: true, positional: ['a', 'b'], flags: { port: '80', quiet: true } })
})

test('a value flag also reads its value after an equals sign', () => {
  expect(parseArgs(['--port=81'], spec)).toEqual({ ok: true, positional: [], flags: { port: '81' } })
})

test('a flag that a verb does not declare is refused', () => {
  expect(parseArgs(['--nope'], spec)).toEqual({ ok: false, error: 'unknown flag --nope' })
  expect(parseArgs(['--nope'])).toEqual({ ok: false, error: 'unknown flag --nope' })
})

test('a value flag with no value, and a boolean flag with one, are refused', () => {
  expect(parseArgs(['--port'], spec)).toEqual({ ok: false, error: 'flag --port needs a value' })
  expect(parseArgs(['--quiet=1'], spec)).toEqual({ ok: false, error: 'flag --quiet takes no value' })
})

test('everything after a double dash is positional', () => {
  expect(parseArgs(['--', '--port', 'x'], spec)).toEqual({ ok: true, positional: ['--port', 'x'], flags: {} })
})
