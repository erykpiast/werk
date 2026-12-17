import { expect, shoot, startWerk, test as base, type Werk, writeProject, added, accepted, AT } from './support/fixture.ts'

const event = (type: string, fields: Record<string, unknown>, at = AT) => ({ type, at, actor: 'fixture', ...fields })

/** A new map: the two top cards and nothing under them. */
const writeFresh = (dir: string) =>
  writeProject(dir, [
    event('map:root-added', { id: 'what', title: 'Our product', why: 'It does things.' }),
    event('map:root-added', { id: 'how', title: 'How it is built', why: 'Small steps.' }),
  ])

/** A map with a parent and a child, a card that was removed on 3 Nov, and a card whose id is near a typo. */
const writeShop = (dir: string) =>
  writeProject(dir, [
    event('map:root-added', { id: 'what', title: 'Our product', why: 'It does things.' }),
    event('map:root-added', { id: 'how', title: 'How it is built', why: 'Small steps.' }),
    added('pay-retries', 'Payments retry', 'what', { why: 'A failed payment is tried again.' }),
    accepted('pay-retries'),
    added('pay-kid', 'Retry waits longer each time', 'pay-retries', { why: 'The wait grows.' }),
    accepted('pay-kid'),
    added('pay-retry', 'Retry a payment', 'what'),
    accepted('pay-retry'),
    event('map:removed', { id: 'pay-retry', reparent: false }, '2026-11-03T10:00:00Z'),
  ])

let fresh: Awaited<ReturnType<typeof startWerk>>
let shop: Awaited<ReturnType<typeof startWerk>>
const test = base.extend<{ fresh: Werk; shop: Werk }>({
  // biome-ignore lint/correctness/noEmptyPattern: Playwright reads the fixtures that a function needs from its first parameter, which must be an object pattern.
  fresh: async ({}, use) => use(fresh.werk),
  // biome-ignore lint/correctness/noEmptyPattern: Playwright reads the fixtures that a function needs from its first parameter, which must be an object pattern.
  shop: async ({}, use) => use(shop.werk),
})
test.beforeAll(async () => {
  ;[fresh, shop] = await Promise.all([startWerk(writeFresh), startWerk(writeShop)])
})
test.afterAll(async () => {
  await Promise.all([fresh.stop(), shop.stop()])
})

test('the requirements card of a new map shows the empty panel, and its button fills the composer and sends nothing', async ({ page, fresh }) => {
  await page.goto(`${fresh.url}/map/what`)
  const panel = page.locator('[data-section="empty"]')
  await expect(panel).toBeVisible()
  await expect(panel.getByRole('heading')).toHaveText('Nothing under this card yet')
  await shoot(page, 'card page empty panel')
  const composer = page.getByRole('textbox', { name: 'Message' })
  await expect(composer).toHaveValue('')
  await panel.getByRole('button', { name: 'Propose the first decisions under this card' }).click()
  await expect(composer).toHaveValue('Propose the first decisions under this card')
  await expect(composer).toBeFocused()
  // Nothing was sent: the conversation is still empty.
  await expect(page.locator('[data-role="message"]')).toHaveCount(0)
})

test('a deeper card with no children shows its detail alone, and a top card with sub-cards has no panel', async ({ page, shop }) => {
  await page.goto(`${shop.url}/map/pay-kid`)
  await expect(page.locator('[data-hero="pay-kid"]')).toBeVisible()
  await expect(page.locator('[data-section="empty"]')).toHaveCount(0)
  await page.goto(`${shop.url}/map/what`)
  await expect(page.locator('[data-section="subcards"]')).toBeVisible()
  await expect(page.locator('[data-section="empty"]')).toHaveCount(0)
})

test('with the card read held back, the page shows the target title and shimmering blocks, not the previous card', async ({ page, shop }) => {
  await page.goto(`${shop.url}/map/pay-retries`)
  await expect(page.locator('[data-hero="pay-retries"]')).toBeVisible()
  const before = await page.locator('[data-hero="pay-retries"] :is(h1,h2,h3,h4)').boundingBox()
  let release: () => void = () => {}
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/view?*', async (route) => {
    await held
    await route.continue()
  })
  await page.locator('[data-tile="pay-kid"]').click()
  const loading = page.locator('[data-state="loading"]')
  await expect(loading).toBeVisible()
  await expect(loading.locator('[data-tag="id"]')).toHaveText('pay-kid')
  await expect(loading.getByRole('heading')).toHaveText('Retry waits longer each time')
  expect(await loading.locator('[data-slot="skeleton"]').count()).toBeGreaterThan(2)
  await expect(page.getByText('A failed payment is tried again.')).toHaveCount(0)
  await expect(page.locator('[data-hero="pay-retries"]')).toHaveCount(0)
  await expect(page.getByRole('navigation', { name: 'Breadcrumbs' }).locator('[aria-current="page"]').first()).toHaveText(
    'Retry waits longer each time',
  )
  const during = await loading.getByRole('heading').boundingBox()
  await shoot(page, 'card page loading')
  release()
  await expect(page.locator('[data-hero="pay-kid"]')).toBeVisible()
  await expect(page.locator('[data-state="loading"]')).toHaveCount(0)
  await expect(page.getByText('The wait grows.')).toBeVisible()
  // The title row stays where the loading page drew it.
  const after = await page.locator('[data-hero="pay-kid"] :is(h1,h2,h3,h4)').boundingBox()
  expect(Math.abs((after?.y ?? 0) - (during?.y ?? 99))).toBeLessThan(2)
  expect(before).not.toBeNull()
})

test('the address of a removed card shows its struck-through last title and the removal date, with the header and its search box', async ({
  page,
  shop,
}) => {
  const response = await page.goto(`${shop.url}/map/pay-retry`)
  expect(response?.status()).toBe(404)
  const page_ = page.locator('[data-missing="removed"]')
  await expect(page_.getByRole('heading')).toHaveText('Retry a payment')
  await expect(page_.getByRole('heading')).toHaveCSS('text-decoration-line', 'line-through')
  await expect(page_).toContainText('Removed from the map, 3 Nov 2026')
  await expect(page_).toContainText('A restore puts the card back')
  await expect(page.getByRole('combobox', { name: 'Search the map' })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Breadcrumbs' })).toBeVisible()
  await shoot(page, 'card page of a removed card')
})

test('the address of a mistyped id shows the nearest existing ids as links, and a link opens the card', async ({ page, shop }) => {
  const response = await page.goto(`${shop.url}/map/pay-retri`)
  expect(response?.status()).toBe(404)
  const missing = page.locator('[data-missing="unknown"]')
  await expect(missing.getByRole('heading', { level: 1 })).toHaveText('No card #pay-retri')
  const links = missing.locator('[data-nearest] a')
  expect(await links.count()).toBeLessThanOrEqual(3)
  await expect(links.first()).toHaveAttribute('href', '/map/pay-retries')
  await expect(page.getByRole('combobox', { name: 'Search the map' })).toBeVisible()
  await shoot(page, 'card page of an unknown id')
  await links.first().click()
  await expect(page.locator('[data-hero="pay-retries"]')).toBeVisible()
})
