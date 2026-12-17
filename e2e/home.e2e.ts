import { expect, HOW_TITLE, shoot, test, WHAT_TITLE } from './support/fixture.ts'

test('the map home shows the requirements and the build rules side by side with their titles', async ({ page, werk }) => {
  await page.goto(`${werk.url}/map`)
  const what = page.locator('[data-card="what"]')
  const how = page.locator('[data-card="how"]')
  await expect(what.getByRole('heading')).toHaveAttribute('title', WHAT_TITLE)
  await expect(how.getByRole('heading')).toHaveAttribute('title', HOW_TITLE)
  const [a, b] = [await what.boundingBox(), await how.boundingBox()]
  if (!a || !b) throw new Error('a column has no box')
  expect(Math.abs(a.y - b.y)).toBeLessThan(2)
  expect(Math.abs(a.width - b.width)).toBeLessThan(2)
  expect(a.x + a.width).toBeLessThanOrEqual(b.x)
  // The why goes through the shared renderer: emphasis becomes markup, and a card id links to its card.
  await expect(what.locator('strong').first()).toHaveText('one thing')
  await expect(what.locator('a.ref')).toHaveAttribute('href', '/map/how')
  await shoot(page, 'map home')
})

test('the page has two panes, a two-row header over the body, and a full-height slot for the chat', async ({ page, werk }) => {
  await page.goto(`${werk.url}/map`)
  const left = page.locator('[data-pane="left"]')
  const right = page.locator('[data-pane="right"]')
  await expect(left.locator('[data-header-row="1"]')).toBeVisible()
  await expect(left.locator('[data-header-row="2"]').getByRole('tab', { name: 'Map' })).toHaveAttribute('aria-selected', 'true')
  await expect(left.locator('[data-slot="view"]')).toBeVisible()
  const viewport = page.viewportSize()
  expect((await right.boundingBox())?.height).toBe(viewport?.height)
  await expect(page.locator('[name="werk-token"]')).toHaveCount(1)
  expect(await page.locator('meta[name="werk-token"]').getAttribute('content')).toMatch(/^[0-9a-f]{20,}$/)
})

test('the colour scheme follows the system at once, with no reload and no toggle', async ({ page, werk }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto(`${werk.url}/map`)
  await page.evaluate(() => {
    ;(window as unknown as { marker: string }).marker = 'same page'
  })
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor)
  const light = await background()
  await shoot(page, 'map home light')

  await page.emulateMedia({ colorScheme: 'dark' })
  await expect.poll(background).not.toBe(light)
  const dark = await background()
  expect(await page.evaluate(() => (window as unknown as { marker: string }).marker)).toBe('same page')
  expect(await page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(true)
  await shoot(page, 'map home dark')

  await page.emulateMedia({ colorScheme: 'light' })
  await expect.poll(background).toBe(light)
  expect(dark).not.toBe(light)
  await expect(page.getByRole('switch')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /theme|dark|light/i })).toHaveCount(0)
})
