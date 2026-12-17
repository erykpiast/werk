import { expect, test } from 'bun:test'
import { agentEnv, launcherScript, runsFromSource } from './launcher.ts'

test('the launcher runs the runtime on the checkout entry, or the installed program alone', () => {
  expect(launcherScript('/usr/bin/bun', '/repo/core/program/src/cli.ts')).toBe(
    `#!/bin/sh\nexec '/usr/bin/bun' '/repo/core/program/src/cli.ts' "$@"\n`,
  )
  expect(launcherScript('/opt/werk/werk', undefined)).toBe(`#!/bin/sh\nexec '/opt/werk/werk' "$@"\n`)
})

test('a path with a quote stays one word', () => {
  expect(launcherScript("/it's/bun", '/a b/cli.ts')).toContain(`'/it'\\''s/bun' '/a b/cli.ts'`)
})

test('the runtime is a source run, any other program is an install', () => {
  expect(runsFromSource('/Users/x/.bun/bin/bun')).toBe(true)
  expect(runsFromSource('bun')).toBe(true)
  expect(runsFromSource('/opt/werk/werk')).toBe(false)
})

test('the launcher folder goes first on the search list, once, and the rest is kept', () => {
  const env = agentEnv({ PATH: '/a:/l:/b', HOME: '/h', GONE: undefined }, '/l')
  expect(env.PATH).toBe('/l:/a:/b')
  expect(env.HOME).toBe('/h')
  expect('GONE' in env).toBe(false)
  expect(agentEnv({}, '/l').PATH).toBe('/l')
})

test('a launcher with scratch settings points the project at the scratch map unless the call names the real map', () => {
  const text = launcherScript('/usr/bin/bun', '/repo/cli.ts', { WERK_LOG: '/s/.werk/log.jsonl', WERK_BOARD: '/s/.werk/board.jsonl' })
  expect(text).toBe(
    `#!/bin/sh\nif [ -z "$WERK_REAL_MAP" ]; then\n  export WERK_LOG='/s/.werk/log.jsonl' WERK_BOARD='/s/.werk/board.jsonl'\nfi\nexec '/usr/bin/bun' '/repo/cli.ts' "$@"\n`,
  )
})
