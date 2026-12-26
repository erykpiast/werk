// The designed look of a screen's states (#how-ui-states): the page that cannot reach the
// server (#ui-unreachable), the card page while it loads (#ui-card-page-loading), for an
// address with no card (#ui-card-page-notfound) and for a top card with nothing below it
// (#ui-card-page-empty). Assertions are on structure; each state keeps a screenshot as
// evidence, which nothing compares.
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

const EVIDENCE = join(import.meta.dirname, 'evidence')
mkdirSync(EVIDENCE, { recursive: true })
const evidence = (page: Page, name: string) => page.screenshot({ path: join(EVIDENCE, `${name}.png`), fullPage: true })

/** POSTs to the chat endpoint, recorded so a spec can prove it never sent one. */
let chatPosts: string[] = []

test.beforeEach(async ({ page }) => {
  chatPosts = []
  await page.route('**/api/chat', async (route) => {
    chatPosts.push(route.request().postData() ?? '')
    await route.abort()
  })
  await page.route('https://esm.sh/**', (route) => route.abort())
  await page.addInitScript(() => localStorage.clear())
})

test.afterEach(() => {
  expect(chatPosts, 'a spec sent a chat message').toEqual([])
})

const hero = (page: Page) => page.locator('#hero')
const heading = (page: Page) => hero(page).getByRole('heading', { level: 1 })
const banner = (page: Page) => page.locator('#unreachable')

/** The graph the page reads, changed by `edit`. The server is shared, so a spec changes what
 *  the page reads and never the log. */
async function patchGraph(page: Page, edit: (data: any) => void) {
  await page.route('**/api/graph', async (route) => {
    const res = await route.fetch()
    const data = await res.json()
    edit(data)
    await route.fulfill({ response: res, json: data })
  })
}

test('a page that cannot reach the server keeps its content, shows a banner with a countdown, and disables writes (#ui-unreachable)', async ({
  page,
}) => {
  // The page's live channel, with a hook to drop it the way a stopping server would.
  await page.addInitScript(() => {
    const Native = window.EventSource
    const open: EventSource[] = []
    window.EventSource = class extends Native {
      constructor(url: string | URL, init?: EventSourceInit) {
        super(url, init)
        open.push(this)
      }
    }
    ;(window as any).__dropLive = () => {
      for (const s of open) {
        s.close()
        s.dispatchEvent(new Event('error'))
      }
    }
  })
  const graphReads: string[] = []
  page.on('request', (r) => r.url().endsWith('/api/graph') && graphReads.push(r.url()))

  await page.goto('/map/upstream')
  await expect(heading(page)).toHaveText('Upstream decision')
  await expect(banner(page)).toBeHidden()
  await expect(hero(page).locator('[data-remove]')).toBeEnabled()

  // The server goes away: the channel drops and every new try fails.
  await page.route('**/api/live', (route) => route.abort())
  await page.evaluate(() => (window as any).__dropLive())
  await expect(banner(page)).toBeVisible()
  await expect(banner(page)).toContainText(/werk is not reachable\. Reconnecting in [123] s/)
  await expect(banner(page).getByRole('button', { name: 'Retry now' })).toBeVisible()
  // The banner sits outside every view, so it covers the Map and the Flow alike.
  await expect(page.locator('#map-view #unreachable')).toHaveCount(0)
  // The page stays readable; the controls that write are disabled.
  await expect(heading(page)).toHaveText('Upstream decision')
  await expect(hero(page).locator('[data-remove]')).toBeDisabled()
  await expect(page.locator('#sections [data-go="downstream"]').first()).toBeVisible()
  await evidence(page, 'unreachable-banner')

  // The countdown runs. It counts down, and starts again after a try that fails.
  await expect(banner(page)).toContainText(/Reconnecting in [12] s/)
  await expect(banner(page)).toContainText('Reconnecting in 3 s', { timeout: 6000 })

  // A message cannot be sent: Enter leaves the text in the composer.
  await expect(page.locator('#chat-composer')).toHaveClass(/writes-off/)
  await page.locator('#chat-input').fill('hello while down')
  await page.locator('#chat-input').press('Enter')
  await expect(page.locator('#chat-input')).toHaveValue('hello while down')
  await page.locator('#chat-input').fill('')

  // Another view keeps the banner.
  await page.locator('#view-toggle').getByRole('button', { name: 'Flow' }).click()
  await expect(page.locator('#flow-view')).toBeVisible()
  await expect(banner(page)).toBeVisible()
  await page.locator('#view-toggle').getByRole('button', { name: 'Map' }).click()

  // The server comes back. Retry now connects at once, and the page reads the whole map.
  await page.unroute('**/api/live')
  const before = graphReads.length
  await banner(page).getByRole('button', { name: 'Retry now' }).click()
  await expect(banner(page)).toBeHidden()
  expect(graphReads.length).toBeGreaterThan(before)
  await expect(hero(page).locator('[data-remove]')).toBeEnabled()
  await expect(page.locator('#chat-composer')).not.toHaveClass(/writes-off/)
})

test('the page reconnects by itself when the countdown ends (#ui-unreachable)', async ({ page }) => {
  await page.addInitScript(() => {
    const Native = window.EventSource
    const open: EventSource[] = []
    window.EventSource = class extends Native {
      constructor(url: string | URL, init?: EventSourceInit) {
        super(url, init)
        open.push(this)
      }
    }
    ;(window as any).__dropLive = () => {
      for (const s of open) {
        s.close()
        s.dispatchEvent(new Event('error'))
      }
    }
  })
  await page.goto('/map/upstream')
  await expect(heading(page)).toHaveText('Upstream decision')
  await page.evaluate(() => (window as any).__dropLive())
  await expect(banner(page)).toBeVisible()
  await expect(hero(page).locator('[data-remove]')).toBeDisabled()
  // The server answers: the next try at the end of the countdown connects.
  await expect(banner(page)).toBeHidden({ timeout: 8000 })
  await expect(hero(page).locator('[data-remove]')).toBeEnabled()
  await expect(page.locator('#live')).toHaveClass(/\bon\b/)
})

test('a card page that waits shows the id and title at once and shimmering blocks for the rest (#ui-card-page-loading)', async ({
  page,
}) => {
  let releaseGraph: () => void = () => {}
  const graphGate = new Promise<void>((resolve) => (releaseGraph = resolve))
  await page.route('**/api/graph', async (route) => {
    await graphGate
    await route.continue()
  })
  await page.goto('/map/upstream', { waitUntil: 'commit' })
  const loading = hero(page).locator('[data-loading="upstream"]')
  await expect(loading).toBeVisible()
  // The title is the header index's, so it needs no wait for the whole map.
  await expect(loading.getByRole('heading', { level: 1 })).toHaveText('Upstream decision')
  await expect(loading.locator('.tag.id')).toHaveText('#upstream')
  expect(await loading.locator('.sk').count()).toBeGreaterThan(2)
  await expect(page.locator('#sections .sk').first()).toBeVisible()
  await expect(page.locator('#hero .why', { hasText: 'Everything below rests on this.' })).toHaveCount(0)
  await evidence(page, 'card-loading')

  releaseGraph()
  await expect(loading).toHaveCount(0)
  await expect(hero(page).locator('.why').first()).toHaveText('Everything below rests on this.')
  await expect(page.locator('#map-view .sk')).toHaveCount(0)
})

test('a card page with no title yet shows the id and blocks, never a blank pane (#ui-card-page-loading)', async ({ page }) => {
  await page.route('**/api/graph', () => new Promise(() => {}))
  await page.route('**/api/index', () => new Promise(() => {}))
  await page.goto('/map/upstream', { waitUntil: 'commit' })
  const loading = hero(page).locator('[data-loading="upstream"]')
  await expect(loading).toBeVisible()
  await expect(loading.locator('.tag.id')).toHaveText('#upstream')
  await expect(loading.locator('h1 .sk')).toBeVisible()
  await evidence(page, 'card-loading-no-title')
})

test('the server answers an index of ids and titles with no bodies (#ui-header-index)', async ({ page }) => {
  const res = await page.request.get('/api/index')
  expect(res.ok()).toBe(true)
  const { nodes } = await res.json()
  expect(nodes).toContainEqual({ id: 'upstream', title: 'Upstream decision' })
  expect(Object.keys(nodes[0]).sort()).toEqual(['id', 'title'])
})

test('a removed card shows its last title struck through, the removal date and a restore hint (#ui-card-page-notfound)', async ({
  page,
}) => {
  const at = new Date(new Date().getFullYear(), 5, 3, 12).toISOString()
  await patchGraph(page, (data) => {
    data.removed = [{ id: 'pay-retry', title: 'Retry a payment', at }]
  })
  await page.goto('/map/pay-retry')
  const page_ = hero(page).locator('[data-notfound="removed"]')
  await expect(page_).toBeVisible()
  const title = page_.getByRole('heading', { level: 1 })
  await expect(title).toHaveText('Retry a payment')
  expect(await title.evaluate((e) => getComputedStyle(e).textDecorationLine)).toContain('line-through')
  await expect(page_).toContainText('Removed from the map, 3 Jun')
  await expect(page_).toContainText('A restore puts it back')
  // The header and its search stay.
  await expect(page.locator('#jump')).toBeVisible()
  await expect(page.locator('#crumbs')).toContainText('Home')
  await evidence(page, 'card-removed')
})

test('an unknown id says no such card and links the nearest ids (#ui-card-page-notfound)', async ({ page }) => {
  await page.goto('/map/upstrem')
  const unknown = hero(page).locator('[data-notfound="unknown"]')
  await expect(unknown.getByRole('heading', { level: 1 })).toHaveText('No card #upstrem')
  const links = unknown.locator('a.ref')
  await expect(links.first()).toHaveText('#upstream')
  expect(await links.count()).toBeLessThanOrEqual(3)
  await expect(page.locator('#jump')).toBeVisible()
  await evidence(page, 'card-unknown')
  await links.first().click()
  await expect(page).toHaveURL(/\/map\/upstream$/)
  await expect(heading(page)).toHaveText('Upstream decision')

  // A removed card is not an unknown id, and an unknown id is not a removed card.
  await expect(page.locator('[data-notfound]')).toHaveCount(0)
})

test('a top card with no sub-cards shows a panel whose button fills the composer and sends nothing (#ui-card-page-empty)', async ({
  page,
}) => {
  await patchGraph(page, (data) => {
    data.nodes = data.nodes.filter((n: any) => n.id !== 'real-db')
    data.edges = data.edges.filter((e: any) => e.from !== 'real-db' && e.to !== 'real-db')
  })
  await page.goto('/map/how')
  const panel = page.locator('#sections [data-empty-panel]')
  await expect(panel).toBeVisible()
  await expect(panel.getByRole('heading')).toHaveText('Nothing under this card yet')
  const start = panel.getByRole('button')
  await expect(start).toHaveCount(1)
  await expect(start).toHaveText('Propose the first decisions under this card')
  // Centred in the page: the panel's middle is the middle of the map pane.
  const [p, m] = [await panel.boundingBox(), await page.locator('#map-view').boundingBox()]
  expect(Math.abs(p!.x + p!.width / 2 - (m!.x + m!.width / 2))).toBeLessThan(3)
  await evidence(page, 'card-empty-top')

  await start.click()
  await expect(page.locator('#chat-input')).toHaveValue('Propose the first decisions under this card')
  await expect(page.locator('#chat-input')).toBeFocused()
  await page.waitForTimeout(200)
  expect(chatPosts).toEqual([])
})

test('a deeper card with no sub-cards has no panel (#ui-card-page-empty)', async ({ page }) => {
  await page.goto('/map/sibling')
  await expect(heading(page)).toHaveText('Sibling card')
  await expect(page.locator('[data-empty-panel]')).toHaveCount(0)
  // A top card that has sub-cards has none either.
  await page.goto('/map/what')
  await expect(heading(page)).toHaveText('Fixture map')
  await expect(page.locator('[data-empty-panel]')).toHaveCount(0)
})
