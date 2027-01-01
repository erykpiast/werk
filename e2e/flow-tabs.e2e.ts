// The tabs of the Flow view against a real server (#ui-flow-tabs): a count on Home opens the
// tab that holds it, and the address keeps the tab, the scope and the filters.
import { expect, type Page, test } from '@playwright/test'
import { join } from 'node:path'

const EVIDENCE = join(import.meta.dirname, 'evidence')

test.beforeEach(async ({ page }) => {
  await page.route('https://esm.sh/**', (route) => route.abort())
  await page.addInitScript(() => localStorage.clear())
})

const tab = (page: Page, name: string) => page.locator('.flow-tabs').getByRole('link', { name })
const current = (page: Page) => page.locator('.flow-tabs [aria-current="page"]')
const shot = async (page: Page, name: string) => {
  await page.screenshot({ path: join(EVIDENCE, `${name}.png`) })
  await page.setViewportSize({ width: 820, height: 900 })
  await page.screenshot({ path: join(EVIDENCE, `${name}-narrow.png`) })
  await page.setViewportSize({ width: 1400, height: 900 })
}

test('each tab has its own address, and a count on Home opens its tab with the filter set', async ({ page }) => {
  await page.goto('/flow')
  await expect(current(page)).toHaveText('Home')
  await expect(page.locator('.flow-tiles')).toBeVisible()
  await expect(page.locator('#flow .flow-table')).toHaveCount(0)
  await shot(page, 'flow-home')

  await page.locator('.flow-tile[data-filter="stale"]').click()
  await expect(page).toHaveURL(/\/flow\/cards\?filter=stale$/)
  await expect(current(page)).toHaveText('Cards')
  await expect(page.locator('.flow-filters [data-filter="stale"]')).toHaveClass(/\bon\b/)
  await expect(page.locator('#flow-list tbody tr')).toHaveCount(1)
  await page.goBack()
  await expect(current(page)).toHaveText('Home')

  await page.locator('a.flow-box.fl-decided').click()
  await expect(page).toHaveURL(/\/flow\/cards\?filter=decided$/)
  await page.goBack()
  await page.locator('.flow-tile', { hasText: 'cross-tree' }).click()
  await expect(page).toHaveURL(/\/flow\/subtrees$/)
  await expect(current(page)).toHaveText('Subtrees')
  await shot(page, 'flow-subtrees')
})

test('a reload, Back and a tab click keep the filters, the sort and the search of a tab', async ({ page }) => {
  await page.goto('/flow/cards')
  const search = page.locator('.flow-search')
  const rows = page.locator('#flow-list tbody tr')
  await page.locator('.flow-filters [data-filter="decided"]').click()
  await page.locator('th[data-sort="id"]').click()
  await search.pressSequentially('stream')
  await expect(page).toHaveURL(/\/flow\/cards\?filter=decided&q=stream&sort=id$/)
  const shown = await rows.count()
  expect(shown).toBeGreaterThan(0)

  await page.reload()
  await expect(search).toHaveValue('stream')
  await expect(page.locator('th[data-sort="id"]')).toHaveAttribute('aria-sort', 'ascending')
  await expect(rows).toHaveCount(shown)
  await shot(page, 'flow-cards')

  await tab(page, 'Home').click()
  await tab(page, 'Cards').click()
  await expect(page).toHaveURL(/\/flow\/cards\?filter=decided&q=stream&sort=id$/)

  // The header's buttons lead back to the same tab and filters.
  await page.locator('#view-toggle [data-view="map"]').click()
  await page.locator('#view-toggle [data-view="flow"]').click()
  await expect(search).toHaveValue('stream')

  // Back walks the clicks, not the keys of the search.
  await page.goto('/flow/cards')
  await page.locator('.flow-filters [data-filter="open"]').click()
  await page.goBack()
  await expect(page).toHaveURL(/\/flow\/cards$/)
  await expect(page.locator('.flow-filters [data-filter="all"]')).toHaveClass(/\bon\b/)

  await page.goto('/flow/subtrees')
  await page.locator('[data-depth="all"]').click()
  await expect(page).toHaveURL(/\/flow\/subtrees\?depth=all$/)
  await page.reload()
  await expect(page.locator('[data-depth="all"]')).toHaveClass(/\bon\b/)
})

test('the Agents tab keeps its pill, search and open log in the address', async ({ page }) => {
  await page.goto('/map/what')
  await page.locator('#tab-pinned .tab-chip.assistant').click()
  await page.locator('#chat-input').fill('a question for the agents tab')
  await page.locator('#chat-input').press('Enter')
  await expect(page.locator('#chat-logs .chat-log:not([hidden]) .msg.you')).toContainText(['a question for the agents tab'])

  await page.goto('/flow/agents')
  const row = page.locator('.ch-table [data-ch-row="assistant"]')
  await expect(row).toBeVisible()
  await page.locator('.ch-search').pressSequentially('assistant')
  await row.locator('.ch-name').click()
  const panel = page.locator('.ch-panel')
  await expect(panel).toBeVisible()
  await expect(page).toHaveURL(/\/flow\/agents\?q=assistant&log=assistant$/)
  await shot(page, 'flow-agents')

  await page.reload()
  await expect(page.locator('.ch-search')).toHaveValue('assistant')
  await expect(panel.locator('.ch-log')).toContainText('a question for the agents tab')

  // The panel belongs to the Agents tab alone.
  await tab(page, 'Home').click()
  await expect(panel).toBeHidden()
  await page.goBack()
  await expect(panel).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL(/\/flow\/agents\?q=assistant$/)
  await expect(panel).toBeHidden()
})
