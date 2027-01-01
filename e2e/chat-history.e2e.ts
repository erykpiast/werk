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
  await page.locator('.flow-tabs').getByRole('link', { name: 'Agents' }).click()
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

// #chat-subagent-logs: a subagent of the assistant is a row too, and its log is its own.
test('a subagent is listed as one, and its log opens read-only and takes new lines', async ({ page }) => {
  await page.goto('/map/what')
  await page.locator('#tab-pinned .tab-chip.assistant').click()
  const paneLog = page.locator('#chat-logs .chat-log:not([hidden])')
  await page.locator('#chat-input').fill('one more comparison [fake:subagent]')
  await page.locator('#chat-input').press('Enter')
  await expect(paneLog.locator('.msg.you', { hasText: 'one more comparison' })).toBeVisible()
  await expect(paneLog.locator('.msg.agent', { hasText: 'It runs.' }).last()).toBeVisible({ timeout: 15_000 })

  await page.locator('#view-toggle [data-view="flow"]').click()
  await page.locator('.flow-tabs').getByRole('link', { name: 'Agents' }).click()
  const search = page.locator('.ch-search')
  await search.fill('subagent')
  const row = page.locator('.ch-table tbody tr').first()
  await expect(row).toContainText('compare layouts')
  await expect(row.locator('.ch-sub')).toHaveText('subagent')
  await expect(row.locator('.topic-chip')).toContainText('t1')
  await expect(row.locator('.ch-st')).toHaveText('running')
  await row.locator('.ch-name').click()

  const panel = page.locator('.ch-panel')
  await expect(panel.locator('.ch-meta .ch-st')).toHaveText('running')
  // The log of a run shows what the chat hides: the command and what it gave.
  await expect(panel.locator('.tool-call', { hasText: 'echo SECRET COMMAND' })).toBeVisible()
  await expect(panel.locator('.ch-log')).toContainText('SECRET OUTPUT')
  await expect(panel.locator('textarea, input, .next-btn')).toHaveCount(0)
  await expect(panel.locator('.ch-log')).toContainText('SECRET LATE NOTE', { timeout: 15_000 })
  await page.screenshot({ path: join(EVIDENCE, 'chat-history-subagent.png') })

  await panel.locator('[data-ch-open="assistant"]').click()
  await expect(panel.locator('.ch-log')).toContainText('one more comparison')
  expect(await panel.textContent()).not.toContain('SECRET')
})
