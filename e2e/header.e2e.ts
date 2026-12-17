import { expect, shoot, test } from './support/fixture.ts'
import { LONG_CARD_TITLE } from './support/fixture.ts'

// The deepest card of the fixture is four levels deep: Home, the requirements, the checkout card, the long card and the deep card.
const NARROW = { width: 800, height: 700 }
const WIDE = { width: 1280, height: 700 }

test('breadcrumbs stay on one line, hide the ancestors behind an ellipsis, and show the full path on hover', async ({ page, werk }) => {
  await page.setViewportSize(NARROW)
  await page.goto(`${werk.url}/map/deep-card`)
  const line = page.locator('[data-crumbs="line"]')
  await expect(line.getByRole('link', { name: 'Home' })).toBeVisible()
  await expect(line.locator('[data-crumbs="ellipsis"]')).toBeVisible()
  await expect(line.getByRole('link', { name: LONG_CARD_TITLE })).toBeVisible()
  await expect(line.getByRole('link', { name: 'Checkout retries a failed payment twice' })).toBeHidden()
  await expect(line.locator('[aria-current="page"]')).toHaveText('A card four levels deep')
  // The line is one line high at any depth.
  const box = await line.boundingBox()
  expect(box?.height).toBeLessThan(24)

  const overlay = page.locator('[data-crumbs="overlay"]')
  await expect(overlay).toBeHidden()
  await line.hover()
  await expect(overlay).toBeVisible()
  for (const title of [LONG_CARD_TITLE, 'Checkout retries a failed payment twice', 'A card four levels deep'])
    await expect(overlay.getByText(title)).toBeVisible()
  // The overlay sits under the line, and the pointer can enter it and click a segment.
  expect((await overlay.boundingBox())?.y).toBeGreaterThanOrEqual((box?.y ?? 0) + (box?.height ?? 0) - 1)
  await shoot(page, 'breadcrumbs-overlay')
  await overlay.getByRole('link', { name: 'Checkout retries a failed payment twice' }).click()
  await expect(page).toHaveURL(`${werk.url}/map/checkout-retry`)
})

test('a path of two segments has no overlay, and a wide pane shows a third segment', async ({ page, werk }) => {
  await page.setViewportSize(NARROW)
  await page.goto(`${werk.url}/map/checkout-retry`)
  await expect(page.locator('[data-crumbs="overlay"]')).toHaveCount(1)
  await page.goto(`${werk.url}/map/what`)
  await expect(page.locator('[data-crumbs="overlay"]')).toHaveCount(0)

  // Narrow: Home, an ellipsis and the last two. Wide: the third segment joins, and the ellipsis stays for the first ancestor.
  await page.goto(`${werk.url}/map/deep-card`)
  await expect(page.locator('[data-crumbs="line"] li:visible')).toHaveCount(4)
  await page.setViewportSize(WIDE)
  await expect(page.locator('[data-crumbs="line"] li:visible')).toHaveCount(5)
})

test('search finds a card by its words, and a hash lists the exact id first', async ({ page, werk }) => {
  await page.goto(`${werk.url}/map`)
  const box = page.getByRole('combobox', { name: 'Search the map' })
  await box.fill('TWICE')
  const rows = page.getByRole('option')
  await expect(rows.first()).toContainText('Checkout retries')
  await shoot(page, 'search-results')

  await box.fill('#how')
  await expect(rows.first()).toHaveAttribute('data-result', 'how')

  // A ghost never appears.
  await box.fill('proposed card')
  await expect(page.getByText('No node matches')).toBeVisible()
  await box.fill('#ghost')
  await expect(page.getByText('No node matches')).toBeVisible()
})

test('Enter opens the selected row at its address, an arrow moves, and Escape clears the box', async ({ page, werk }) => {
  await page.goto(`${werk.url}/map`)
  const box = page.getByRole('combobox', { name: 'Search the map' })
  await box.fill('#card')
  await expect(page.getByRole('option')).toHaveCount(2)
  await box.press('ArrowDown')
  await box.press('Enter')
  await expect(page).toHaveURL(`${werk.url}/map/deep-card`)

  await page.getByRole('combobox', { name: 'Search the map' }).fill('checkout')
  await page.getByRole('combobox', { name: 'Search the map' }).press('Escape')
  await expect(page.getByRole('combobox', { name: 'Search the map' })).toHaveValue('')
  await expect(page.getByRole('listbox')).toHaveCount(0)

  await page.getByRole('combobox', { name: 'Search the map' }).fill('retries')
  await page.getByRole('option').first().click()
  await expect(page).toHaveURL(`${werk.url}/map/checkout-retry`)
})
