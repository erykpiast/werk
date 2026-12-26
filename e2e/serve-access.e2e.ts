// #proj-serve-trust in a real browser: the page's own changes carry the token, and a page that
// holds an old one, as after a server restart, reads the new one and sends the change again.
import { expect, test } from '@playwright/test'

test('a change from the page carries the token, and a refused one is sent again', async ({ page }) => {
  await page.route('https://esm.sh/**', (route) => route.abort())
  const sent: (string | undefined)[] = []
  await page.route('**/api/convo/unpark', async (route) => {
    sent.push(route.request().headers()['x-werk-token'])
    if (sent.length > 1) return route.continue()
    await route.fulfill({ status: 403, headers: { 'x-werk-refused': 'token' }, json: { ok: false } })
  })
  await page.goto('/')
  await expect(page.locator('#sections .home-top h2').first()).toHaveText('Fixture map')
  const token = await page.locator('meta[name="werk-token"]').getAttribute('content')
  // The same call the tab strip makes, from the page's own origin and through its own fetch.
  const status = await page.evaluate(async () => (await fetch('/api/convo/unpark', { method: 'POST', body: '{"name":"main"}' })).status)
  expect(status).toBe(200)
  expect(sent.slice(-2)).toEqual([token!, token!])
})
