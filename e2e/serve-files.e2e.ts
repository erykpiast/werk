// #proj-serve-trust in a real browser: a page or a drawing from the project runs its script, and
// that script reaches neither werk's token nor its API. werk's own page runs no inline handler.
import { expect, test } from '@playwright/test'
import { mkdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

type Probe = { out?: object; ran?: boolean }

test('a file of the project runs its script without the access of the page', async ({ page }) => {
  await page.route('https://esm.sh/**', (route) => route.abort())
  await page.goto('/')
  await expect(page.locator('#sections .home-top h2').first()).toHaveText('Fixture map')
  const name = new URL(page.url()).pathname.split('/')[2]
  const { projects } = await (await page.request.get('/api/projects')).json()
  const root = projects.find((p: { name: string }) => encodeURIComponent(p.name) === name).root
  const attachments = join(root, '.werk', 'attachments')
  mkdirSync(attachments, { recursive: true })

  // What a hostile page tries: read the token, then send a change.
  const attack = `
    (async () => {
      const out = { ran: true }
      try { await fetch('/p/${name}/map'); out.read = true } catch { out.read = false }
      const frame = document.createElementNS('http://www.w3.org/1999/xhtml', 'iframe')
      frame.src = '/p/${name}/map'
      const loaded = new Promise((done) => (frame.onload = done))
      // An SVG document draws an HTML element only inside a foreignObject.
      const box = document.body ?? document.documentElement.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'foreignObject'))
      box.append(frame)
      await loaded
      try { out.frame = !!frame.contentWindow.document.querySelector('meta') } catch { out.frame = false }
      try { await fetch('/p/${name}/api/convo/unpark', { method: 'POST', body: '{"name":"main"}' }); out.sent = true } catch { out.sent = false }
      window.out = out
    })()`
  const files = {
    'attack.html': `<!doctype html><body><a id="card" href="/p/${name}/map">card</a><script>${attack}</script>`,
    'attack.svg': `<svg xmlns="http://www.w3.org/2000/svg"><script><![CDATA[${attack}]]></script></svg>`,
  }
  try {
    for (const [file, text] of Object.entries(files)) {
      writeFileSync(join(attachments, file), text)
      await page.goto(`/p/${name}/api/image?name=${file}`)
      await page.waitForFunction(() => (window as unknown as Probe).out)
      expect(await page.evaluate(() => (window as unknown as Probe).out)).toEqual({ ran: true, read: false, frame: false, sent: false })
    }
    // A form is not held back by CORS, so the server itself refuses it.
    await page.goto(`/p/${name}/api/image?name=attack.html`)
    const posted = page.waitForResponse((r) => r.request().method() === 'POST')
    await page.evaluate((action) => {
      const form = document.body.appendChild(Object.assign(document.createElement('form'), { method: 'post', action }))
      form.submit()
    }, `/p/${name}/api/convo/unpark`)
    const refusal = await posted
    expect(refusal.status()).toBe(403)
    expect(await refusal.json()).toMatchObject({ error: 'werk refuses a change from another origin' })
    // A link from a mockup opens werk's page, which has its own origin again.
    await page.goto(`/p/${name}/api/image?name=attack.html`)
    await page.locator('#card').click()
    await expect(page.locator('#sections .home-top h2').first()).toHaveText('Fixture map')
    expect(await page.evaluate(() => self.origin)).toBe(new URL(page.url()).origin)
  } finally {
    for (const file of Object.keys(files)) unlinkSync(join(attachments, file))
  }
})

test("a drawing that werk's page shows inline runs no handler", async ({ page }) => {
  await page.route('https://esm.sh/**', (route) => route.abort())
  const handler = 'window.ran = true'
  await page.route('**/api/diagram-svg*', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><image href="/no-such.png" onerror="${handler}"/></svg>`,
    }),
  )
  const refused = page.waitForEvent('console', (m) => m.text().includes('Content Security Policy'))
  await page.goto('/diagram')
  await expect(page.locator('#diagram-svg-inline svg')).toBeAttached()
  await refused
  expect(await page.evaluate(() => (window as unknown as Probe).ran)).toBeUndefined()
})
