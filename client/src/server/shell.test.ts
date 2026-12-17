import { expect, test } from 'bun:test'
import { bootScript, fillShell } from './shell.ts'

const TEMPLATE =
  '<meta name="werk-token" content="__WERK_TOKEN__"><script>/*__WERK_BOOT__*/</script><title>__WERK_TITLE__</title><div>__WERK_APP__</div>'

test('the shell takes the token, the title, the boot script and the page body, each once', () => {
  const html = fillShell(TEMPLATE, { token: 'abc123', title: 'Map · werk', app: '<p>body</p>', boot: 'boot()' })
  expect(html).toBe('<meta name="werk-token" content="abc123"><script>boot()</script><title>Map · werk</title><div><p>body</p></div>')
})

test('a title or a token with markup in it cannot leave its attribute or its tag, and a body with a dollar sign stays whole', () => {
  const html = fillShell(TEMPLATE, { token: '"><script>x</script>', title: '<b>t</b>', app: 'costs $& and $1', boot: '' })
  expect(html).not.toContain('<script>x</script>')
  expect(html).toContain('&#60;b&#62;t&#60;/b&#62;')
  expect(html).toContain('costs $& and $1')
})

test('the boot script goes to the last place on the bare address and restores the chat width on every page', () => {
  const script = bootScript('map')
  expect(script).toContain("location.pathname==='/'")
  expect(script).toContain('"werk:place:map"')
  expect(script).toContain('"/map"')
  expect(script).toContain('"werk:chat-width"')
  expect(script).toContain('--chat-width')
  // It is plain script that a browser runs before the page draws, so it must parse.
  expect(() => new Function(script)).not.toThrow()
})

test('the boot script runs in a browser without storage and leaves the page alone', () => {
  const calls: string[] = []
  const run = new Function('location', 'localStorage', 'document', bootScript('map'))
  run(
    { pathname: '/map', replace: (to: string) => calls.push(to) },
    { getItem: () => '584' },
    { documentElement: { style: { setProperty: (name: string, value: string) => calls.push(`${name}=${value}`) } } },
  )
  expect(calls).toEqual(['--chat-width=584px'])
  calls.length = 0
  run(
    { pathname: '/', replace: (to: string) => calls.push(to) },
    { getItem: () => '/map/what' },
    { documentElement: { style: { setProperty: () => {} } } },
  )
  expect(calls).toEqual(['/map/what'])
  calls.length = 0
  run({ pathname: '/', replace: (to: string) => calls.push(to) }, { getItem: () => null }, { documentElement: { style: { setProperty: () => {} } } })
  expect(calls).toEqual(['/map'])
  // A browser that refuses storage throws; the script swallows it.
  expect(() =>
    run(
      { pathname: '/map', replace: () => {} },
      {
        getItem: () => {
          throw new Error('refused')
        },
      },
      { documentElement: { style: { setProperty: () => {} } } },
    ),
  ).not.toThrow()
})
