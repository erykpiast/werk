import { expect, test } from './support/fixture.ts'

test('the bare address opens the home, and then the card last open on the map', async ({ page, werk }) => {
  await page.goto(`${werk.url}/`)
  await expect(page).toHaveURL(`${werk.url}/map`)

  await page.goto(`${werk.url}/map/checkout-retry`)
  await page.goto(`${werk.url}/`)
  await expect(page).toHaveURL(`${werk.url}/map/checkout-retry`)
  await expect(page.locator('[data-card="checkout-retry"]')).toBeVisible()
})

test('the Map tab reopens the card last open, and the home is never kept as a place', async ({ page, werk }) => {
  await page.goto(`${werk.url}/map`)
  await page.getByRole('tab', { name: 'Map' }).click()
  await expect(page).toHaveURL(`${werk.url}/map`)

  await page.goto(`${werk.url}/map/long-card`)
  await page.goto(`${werk.url}/map`)
  await expect(page.getByRole('tab', { name: 'Map' })).toHaveAttribute('aria-selected', 'true')
  await page.getByRole('tab', { name: 'Map' }).click()
  await expect(page).toHaveURL(`${werk.url}/map/long-card`)
})

test('the tabs come from the views that are built: the map has one, and the board has none yet', async ({ page, werk }) => {
  await page.goto(`${werk.url}/map`)
  await expect(page.getByRole('tab')).toHaveCount(1)
  await expect(page.getByRole('tab', { name: 'Board' })).toHaveCount(0)
})
