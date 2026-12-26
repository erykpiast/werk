// The tab strip against a real server and the fake claude: a fork always forks (#chat-tabs-open),
// the menu of conversations opens on a focused search box (#chat-tabs-search), a clear parks the
// conversation and opens an empty one (#chat-tabs-clear), and a double click renames a tab
// (#chat-title). Assertions are on structure only.
import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.route('https://esm.sh/**', (route) => route.abort())
  await page.addInitScript(() => localStorage.clear())
})

type Page = import('@playwright/test').Page
const active = (page: Page) => page.locator('.tab-chip.active')

/** Press "+" and wait until the fork is the focused tab. Returns its name. */
async function fork(page: Page) {
  const was = await active(page).getAttribute('data-tab')
  await page.locator('#tab-add').click()
  await expect(active(page)).not.toHaveAttribute('data-tab', was!)
  return (await active(page).getAttribute('data-tab'))!
}

test('the plus button forks every time, also on a card that another tab already has (#chat-tabs-open)', async ({ page }) => {
  await page.goto('/map/what')
  await expect(active(page)).toHaveCount(1)
  const seen = [await active(page).getAttribute('data-tab')]
  for (let i = 0; i < 2; i++) {
    await page.locator('#tab-add').click()
    await expect(active(page)).not.toHaveAttribute('data-tab', seen.at(-1)!)
    seen.push(await active(page).getAttribute('data-tab'))
  }
  // Three different conversations: the second press did not switch to the tab the first made.
  expect(new Set(seen).size).toBe(3)
})

test('the menu opens on a focused search box that narrows the list (#chat-tabs-search)', async ({ page }) => {
  await page.goto('/map/what')
  await page.locator('#tab-add').click()
  await expect(page.locator('#tab-more')).toBeVisible()
  await page.locator('#tab-more').click()
  await expect(page.locator('#tab-search')).toBeFocused()
  const all = await page.locator('#tab-rows [data-pick]').count()
  expect(all).toBeGreaterThan(1)

  await page.locator('#tab-search').fill('zzz no such conversation')
  await expect(page.locator('#tab-rows .tab-none')).toBeVisible()
  await page.locator('#tab-search').press('Escape')
  await expect(page.locator('#tab-search')).toHaveValue('')
  await expect(page.locator('#tab-rows [data-pick]')).toHaveCount(all)

  // A word of the card id narrows the list, and Enter picks the first row left.
  await page.locator('#tab-search').fill('what')
  const rows = page.locator('#tab-rows [data-pick]')
  expect(await rows.count()).toBeGreaterThan(0)
  const first = await rows.first().getAttribute('data-pick')
  await page.locator('#tab-search').press('Enter')
  await expect(page.locator('#tab-parked-menu')).toBeHidden()
  await expect(active(page)).toHaveAttribute('data-tab', first!)
})

test('a clear parks the conversation and opens an empty one on the same card (#chat-tabs-clear)', async ({ page }) => {
  await page.goto('/map/what')
  const before = await fork(page)
  await page.locator('#context-pie').click()
  await page.locator('#context-clear').click()
  await expect(active(page)).not.toHaveAttribute('data-tab', before!)
  // The old conversation is on the list, not gone.
  await expect(page.locator(`.tab-chip[data-tab="${before}"]`)).toHaveCount(0)
  await page.locator('#tab-more').click()
  await expect(page.locator(`#tab-rows [data-pick="${before}"]`)).toHaveCount(1)
})

test('a clear keeps the map on the card the tab was showing (#chat-tabs-clear)', async ({ page }) => {
  await page.goto('/map/what')
  await fork(page)
  await page.locator('#context-pie').click()
  await page.locator('#context-clear').click()
  await expect(page.locator('#context-pop')).toBeHidden()
  await expect(page).toHaveURL(/\/map\/what$/)

  // The tab moved to another card before the clear: the replacement opens there, not on its home.
  await page.goto('/map/how')
  await page.locator('#context-pie').click()
  await page.locator('#context-clear').click()
  await expect(page.locator('#context-pop')).toBeHidden()
  await expect(page).toHaveURL(/\/map\/how$/)
})

test('a double click renames a tab, and the menu shows the new title (#chat-title)', async ({ page }) => {
  await page.goto('/map/what')
  const name = await fork(page)
  page.once('dialog', (d) => d.accept('plan stall'))
  await active(page).dblclick()
  await page.locator('#tab-more').click()
  await expect(page.locator(`#tab-rows [data-pick="${name}"] small`)).toHaveText('plan stall')
})

test('an image pasted in one tab stays with that tab and never goes with another tab (#chat-tabs-follow)', async ({ page }) => {
  await page.goto('/map/what')
  const first = await active(page).getAttribute('data-tab')
  const second = await fork(page)
  // A 1x1 PNG pasted into the composer of the second tab.
  await page.locator('#chat-input').evaluate((input) => {
    const bytes = Uint8Array.from(
      atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='),
      (c) => c.charCodeAt(0),
    )
    const data = new DataTransfer()
    data.items.add(new File([bytes], 'dot.png', { type: 'image/png' }))
    input.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  await expect(page.locator('#shots .shot:not(.loading)')).toHaveCount(1)

  await page.locator(`.tab-chip[data-tab="${first}"]`).click()
  await expect(active(page)).toHaveAttribute('data-tab', first!)
  await expect(page.locator('#shots .shot')).toHaveCount(0)

  await page.locator(`.tab-chip[data-tab="${second}"]`).click()
  await expect(page.locator('#shots .shot')).toHaveCount(1)
})
