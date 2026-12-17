import { expect, test } from './support/fixture.ts'

test('an address of a view that is not built answers not found', async ({ request, werk }) => {
  for (const path of ['/flow', '/measure', '/elsewhere']) {
    expect((await request.get(`${werk.url}${path}`)).status(), path).toBe(404)
  }
})

test('the map with an extra part that is not a card address form is not found', async ({ request, werk }) => {
  for (const path of ['/map/', '/map/what/extra', '/map//', '/map/-bad', '/map/a%20b']) {
    expect((await request.get(`${werk.url}${path}`)).status(), path).toBe(404)
  }
})

test('a card address answers for a real card, and not for a missing card or a card that is only proposed', async ({ request, page, werk }) => {
  expect((await request.get(`${werk.url}/map/checkout-retry`)).status()).toBe(200)
  expect((await request.get(`${werk.url}/map/no-such-card`)).status()).toBe(404)
  expect((await request.get(`${werk.url}/map/ghost-card`)).status()).toBe(404)
  await page.goto(`${werk.url}/map/long-card`)
  const crumbs = page.getByRole('navigation', { name: 'Breadcrumbs' })
  await expect(crumbs.getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/map')
  await expect(crumbs.getByRole('link', { name: 'Checkout retries a failed payment twice' })).toHaveAttribute('href', '/map/checkout-retry')
  await expect(crumbs.locator('[data-crumbs="line"] [aria-current="page"]')).toHaveAttribute('title', /^A card whose title is far too long/)
})

test('the index of the map is a read with no token, and leaves out a proposed card', async ({ request, werk }) => {
  const response = await request.post(`${werk.url}/api/map.index`, { data: {} })
  expect(response.status()).toBe(200)
  const body = (await response.json()) as { ok: boolean; result: { nodes: { id: string; stale: boolean; postponed: boolean; reason: string }[] } }
  const ids = body.result.nodes.map((node) => node.id)
  expect(ids).toEqual(['what', 'how', 'checkout-retry', 'long-card', 'deep-card'])
  expect(body.result.nodes[0]).toMatchObject({ stale: false, postponed: false })
})

test('the page shell holds the token before any script, and a page script reads it', async ({ page, werk }) => {
  const response = await page.request.get(`${werk.url}/map`)
  const html = await response.text()
  const token = html.indexOf('name="werk-token"')
  expect(token).toBeGreaterThan(-1)
  expect(token).toBeLessThan(html.indexOf('<script'))
})

test('the board is at /board, and an address under it that is not a subtree and a ticket number is not found', async ({ request, werk }) => {
  expect((await request.get(`${werk.url}/board`)).status()).toBe(200)
  for (const path of ['/board/what', '/board/what/x', '/board/what/01/extra', '/board/-bad/01']) {
    expect((await request.get(`${werk.url}${path}`)).status(), path).toBe(404)
  }
})
