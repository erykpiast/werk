import { expect, test } from 'bun:test'
import { cleanEnv, isCleanRun } from './clean-env.ts'

const options = { home: '/tmp/home', agentDir: '/fake/bin' }

test('every setting that starts with a removed prefix is gone, a later one too', () => {
  const env = cleanEnv(
    {
      WERK_LOG: '/x',
      WERK_BRAND_NEW: '1',
      CLAUDECODE: '1',
      CLAUDE_CODE_OAUTH_TOKEN: 't',
      ANTHROPIC_API_KEY: 'k',
      GIT_DIR: '.',
      GIT_AUTHOR_NAME: 'n',
      KEEP_ME: 'yes',
    },
    options,
  )
  expect(Object.keys(env).sort()).toEqual(['HOME', 'KEEP_ME', 'PATH'])
})

test('every other setting stays, and a kept setting survives its prefix', () => {
  const env = cleanEnv(
    { LANG: 'C', TERM: 'xterm', WERK_PORT_FIRST: '41100', WERK_PORT_LAST: '41199', WERK_DEV: '1' },
    { ...options, keep: ['WERK_PORT_FIRST', 'WERK_PORT_LAST'] },
  )
  expect(env).toMatchObject({ LANG: 'C', TERM: 'xterm', WERK_PORT_FIRST: '41100', WERK_PORT_LAST: '41199' })
  expect(env.WERK_DEV).toBeUndefined()
})

test('the home folder is the fresh one', () => {
  expect(cleanEnv({ HOME: '/Users/real' }, options).HOME).toBe('/tmp/home')
})

test('the fake agent goes first on the search list, once', () => {
  expect(cleanEnv({ PATH: '/usr/bin:/bin' }, options).PATH).toBe('/fake/bin:/usr/bin:/bin')
  expect(cleanEnv({ PATH: '/fake/bin:/usr/bin' }, options).PATH).toBe('/fake/bin:/usr/bin')
  expect(cleanEnv({}, options).PATH).toBe('/fake/bin')
})

test('a cleaned environment cleans to itself, and the input is not changed', () => {
  const input = { WERK_X: '1', PATH: '/usr/bin' }
  const once = cleanEnv(input, options)
  expect(input).toEqual({ WERK_X: '1', PATH: '/usr/bin' })
  expect(cleanEnv(once, options)).toEqual(once)
})

test('a run is clean only when the fake agent is first on the search list', () => {
  expect(isCleanRun({ PATH: '/fake/bin:/usr/bin' }, '/fake/bin')).toBe(true)
  expect(isCleanRun({ PATH: '/usr/bin:/fake/bin' }, '/fake/bin')).toBe(false)
  expect(isCleanRun({}, '/fake/bin')).toBe(false)
})
