// The chats in the Flow view against a real server and the fake claude (#chat-history): a row
// opens a read-only panel, the panel takes a line of a chat that is running without a reload,
// it shows no subagent output, and it covers neither the state pills nor the search field.
import { expect, test } from '@playwright/test'
import { join } from 'node:path'

const EVIDENCE = join(import.meta.dirname, 'evidence')

test.beforeEach(async ({ page }) => {
  await page.route('https://esm.sh/**', (route) => route.abort())
  await page.addInitScript(() => localStorage.clear())
})

test('a chat opens read-only beside the list, and its new lines arrive live', async ({ page }) => {
  await page.goto('/map/what')
  await page.locator('#tab-pinned .tab-chip.assistant').click()
  const input = page.locator('#chat-input')
  const paneLog = page.locator('#chat-logs .chat-log:not([hidden])')
  const say = async (text: string) => {
    await input.fill(text)
    await input.press('Enter')
    await expect(paneLog.locator('.msg.you', { hasText: text })).toBeVisible()
  }
  await say('first question for the history [fake:subagent]')
  await expect(paneLog.locator('.msg.agent', { hasText: 'It runs.' }).last()).toBeVisible({ timeout: 15_000 })

  await page.locator('#view-toggle [data-view="flow"]').click()
  const row = page.locator('.ch-table [data-ch-row="assistant"]')
  await expect(row).toBeVisible()
  await row.locator('.ch-name').click()
  const panel = page.locator('.ch-panel')
  await expect(panel).toBeVisible()
  await expect(panel.locator('.ch-log')).toContainText('first question for the history')
  await expect(panel.locator('.ch-log')).toContainText('It runs.')
  expect(await panel.textContent()).not.toContain('SECRET')
  await expect(panel.locator('textarea, input, .next-btn')).toHaveCount(0)

  // The panel starts right of the pills and the search field.
  const left = (await panel.boundingBox())!.x
  for (const part of ['.ch-search', '.ch [data-ch-state="parked"]']) {
    const box = (await page.locator(part).boundingBox())!
    expect(box.x + box.width).toBeLessThanOrEqual(left)
  }

  await say('second question, sent while the reader is open')
  await expect(panel.locator('.ch-log')).toContainText('second question, sent while the reader is open')
  await page.screenshot({ path: join(EVIDENCE, 'chat-history.png') })

  await panel.locator('.ch-close').click()
  await expect(panel).toBeHidden()
})
