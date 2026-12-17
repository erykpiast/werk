import { expect, test } from 'bun:test'
import { restoreGlobals, RUNTIME_GLOBALS, snapshotGlobals } from './runtime-globals.ts'

test('a snapshot holds each runtime global, and a restore puts the saved values back after they were replaced', () => {
  const holder: Record<string, unknown> = Object.fromEntries(RUNTIME_GLOBALS.map((name) => [name, `own ${name}`]))
  const saved = snapshotGlobals(holder)
  for (const name of RUNTIME_GLOBALS) holder[name] = 'replaced by a DOM'
  restoreGlobals(saved, holder)
  for (const name of RUNTIME_GLOBALS) expect(holder[name]).toBe(`own ${name}`)
})

test('the run has one DOM, and the runtime keeps its own network and timers', () => {
  expect(typeof document).toBe('object')
  expect(document.createElement('div').tagName).toBe('DIV')
  expect(fetch.toString()).toContain('[native code]')
  expect(Response.name).toBe('Response')
  expect(new Response('x').body).toBeInstanceOf(ReadableStream)
  expect(Bun.version).toBeTruthy()
})
