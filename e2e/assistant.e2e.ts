// The assistant tab against a real server and the fake claude: its chip is pinned first in a
// colour of its own, Cmd+1 selects it, it has no close control and stays out of the menu
// (#chat-assistant-tab); one topic chip stands above each block of one topic, and the view of one
// topic repeats none (#chat-assistant-topics). Assertions are on structure only; the screenshot is evidence.
import { expect, test } from '@playwright/test'
import { join } from 'node:path'

type Page = import('@playwright/test').Page
const EVIDENCE = join(import.meta.dirname, 'evidence')
const evidence = (page: Page, name: string) => page.screenshot({ path: join(EVIDENCE, `${name}.png`), fullPage: true })

test.beforeEach(async ({ page }) => {
  await page.route('https://esm.sh/**', (route) => route.abort())
  await page.addInitScript(() => localStorage.clear())
})

const assistant = (page: Page) => page.locator('#tab-pinned .tab-chip.assistant')

test('the assistant chip is pinned first, in its own colour, and Cmd+1 selects it (#chat-assistant-tab)', async ({ page }) => {
  await page.goto('/map/what')
  await expect(assistant(page)).toBeVisible()
  await expect(assistant(page)).toHaveAttribute('data-tab', 'assistant')
  await expect(assistant(page).locator('.tab-close')).toHaveCount(0)
  // First on the strip: left of every other chip, and the other chips' keys start at 2.
  const first = page.locator('#tab-chips .tab-chip').first()
  const [a, b] = await Promise.all([assistant(page).boundingBox(), first.boundingBox()])
  expect(a!.x).toBeLessThan(b!.x)
  await expect(first.locator('.tab-key')).toHaveText('⌘2')
  // Its colour is the assistant's own role, not the colour of a normal chip.
  const colour = (loc: ReturnType<Page['locator']>) => loc.evaluate((e) => getComputedStyle(e).borderTopColor)
  expect(await colour(assistant(page))).not.toBe(await colour(first))

  await page.keyboard.press('Meta+1')
  await expect(assistant(page)).toHaveClass(/active/)
  await page.keyboard.press('Meta+2')
  await expect(first).toHaveClass(/active/)
  await page.keyboard.press('Meta+BracketLeft')
  await expect(assistant(page)).toHaveClass(/active/)

  // A fork does not push the assistant off the first place, and the menu does not list it.
  await page.locator('#tab-add').click()
  await expect(page.locator('#tab-pinned .tab-chip')).toHaveCount(1)
  await page.locator('#tab-more').click()
  await expect(page.locator('#tab-rows [data-pick="assistant"]')).toHaveCount(0)
  await evidence(page, 'assistant-tab')
})

test('the whole chat draws one chip above each block of one topic, on a tint of its colour (#chat-assistant-topics)', async ({ page }) => {
  await page.goto('/map/what')
  await assistant(page).click()
  await expect(assistant(page)).toHaveClass(/active/)
  const log = page.locator('.chat-log:not([hidden])')
  // The first test that writes to the assistant, so the blocks below are the only ones.
  await expect(log.locator('.msg.you')).toHaveCount(0)
  const input = page.locator('#chat-input')
  const say = async (text: string) => {
    await input.fill(text)
    await input.press('Enter')
  }
  const mine = (text: string) => log.locator('.msg.you', { hasText: text })
  const heads = log.locator('.topic-head')
  // The chip above each block, and the lines of the log that stand under a topic with no chip.
  const background = (loc: ReturnType<Page['locator']>) => loc.evaluate((e) => getComputedStyle(e, '::after').backgroundColor)

  await say('compare the layouts [fake:topic]')
  await expect(log.locator('.msg.late')).toHaveCount(1, { timeout: 15_000 })
  await say('compare them again [fake:topic]')
  await expect(log.locator('.msg.late')).toHaveCount(2, { timeout: 15_000 })
  // Two messages, their replies, calls and late results of one topic are one block: one chip.
  await expect(heads).toHaveText(['t1 board-layout'])
  await expect(log.locator('.topic-chip')).toHaveCount(1)
  await expect(mine('compare the layouts')).toHaveClass(/topic-tint-1/)

  // A message that waits for its reply has no topic yet. It gets one when the reply arrives.
  await say('a slow reply [fake:stream]')
  await expect(log.locator('.msg.agent', { hasText: 'Half of it' })).toHaveClass(/topic-tint-1/)
  await say('and the retries [fake:topic2]')
  await expect(mine('and the retries')).toBeVisible()
  await expect(mine('and the retries')).not.toHaveClass(/topic-tint/)
  await expect(mine('and the retries')).toHaveClass(/topic-tint-2/, { timeout: 15_000 })
  await expect(log.locator('.msg.late')).toHaveCount(3, { timeout: 15_000 })
  await expect(heads).toHaveText(['t1 board-layout', 't2 retries'])
  await expect(log.locator('.topic-chip')).toHaveCount(2)
  // The chip stands right above the first message of its block, in one colour with it.
  const [head, first] = await Promise.all([heads.last().boundingBox(), mine('and the retries').boundingBox()])
  expect(first!.y).toBeGreaterThan(head!.y)
  expect(first!.y - (head!.y + head!.height)).toBeLessThan(16)
  expect(await background(heads.last())).toBe(await background(mine('and the retries')))
  expect(await background(heads.last())).not.toBe(await background(heads.first()))

  // A reply with no prefix gives its message no topic, and no tint.
  await say('something with no topic')
  await expect(log.locator('.msg.agent', { hasText: 'something with no topic' })).toBeVisible({ timeout: 15_000 })
  await expect(mine('something with no topic')).not.toHaveClass(/topic-tint/)
  await expect(heads).toHaveCount(2)
  await evidence(page, 'assistant-topic-blocks')

  // A reload draws the same blocks.
  await page.reload()
  await assistant(page).click()
  await expect(heads).toHaveText(['t1 board-layout', 't2 retries'])
  await expect(mine('and the retries')).toHaveClass(/topic-tint-2/)
  await expect(mine('something with no topic')).not.toHaveClass(/topic-tint/)
})

test('a reply block and a late subagent result show their topic chip (#chat-assistant-topics)', async ({ page }) => {
  await page.goto('/map/what')
  await assistant(page).click()
  await expect(assistant(page)).toHaveClass(/active/)
  await page.locator('#chat-input').fill('compare two board layouts [fake:topic]')
  await page.locator('#chat-input').press('Enter')
  const log = page.locator('.chat-log:not([hidden])')
  const reply = log.locator('.msg.agent', { hasText: 'A prototyper compares the layouts.' }).last()
  await expect(reply).toBeVisible({ timeout: 15_000 })
  await expect(reply).not.toContainText('[t1')
  const late = log.locator('.msg.late[data-topic="t1"]')
  await expect(late).toHaveCount(3, { timeout: 15_000 })
  // The same topic has the same colour behind the reply and the late result.
  await expect(late.last()).toContainText('compare layouts')
  await expect(reply).toHaveClass(/topic-tint-1/)
  await expect(late.last()).toHaveClass(/topic-tint-1/)
  await expect(log.locator('.topic-head').last()).toHaveText('t1 board-layout')
  await evidence(page, 'assistant-topics')
})

test('no subagent output or prompt shows in the chat or the background line, also after a reload (#chat-assistant)', async ({ page }) => {
  await page.goto('/map/what')
  await assistant(page).click()
  await expect(assistant(page)).toHaveClass(/active/)
  await page.locator('#chat-input').fill('compare two board layouts [fake:subagent]')
  await page.locator('#chat-input').press('Enter')
  const log = page.locator('.chat-log:not([hidden])')
  // While the call streams, it shows its name and none of its input.
  await expect(log.locator('.tool-call').last()).toContainText('Agent')
  expect(await log.textContent()).not.toContain('SECRET PROMPT')
  const line = page.locator('#bg-line')
  const quiet = async () => {
    await expect(log.locator('.msg.agent', { hasText: 'It runs.' }).last()).toBeVisible({ timeout: 15_000 })
    await expect(line).toHaveText('running in the background: [t1] compare layouts')
    // textContent reads the folded tool calls too.
    expect(await log.textContent()).not.toContain('SECRET')
  }
  await quiet()
  await evidence(page, 'assistant-subagent')
  await page.reload()
  await assistant(page).click()
  await quiet()
})

test('a click on a topic chip shows that topic alone, and the next message goes to it (#chat-assistant-topics)', async ({ page }) => {
  await page.goto('/map/what')
  await assistant(page).click()
  await expect(assistant(page)).toHaveClass(/active/)
  const log = page.locator('.chat-log:not([hidden])')
  const input = page.locator('#chat-input')
  const say = async (text: string) => {
    await input.fill(text)
    await input.press('Enter')
  }
  const mine = (text: string) => log.locator('.msg.you', { hasText: text })
  const bar = page.locator('#filter-bar')
  const to = page.locator('#to-topic')

  // The log holds the late results of the tests before this one. Wait for the new one.
  await expect(log.locator('.msg.agent').first()).toBeVisible()
  const lates = log.locator('.msg.late[data-topic="t1"]')
  const before = await lates.count()
  await say('layouts for the filter [fake:topic]')
  await expect(lates).toHaveCount(before + 1, { timeout: 15_000 })
  await say('retries for the filter [fake:topic2]')
  await expect(log.locator('.msg.late[data-topic="t2"]').last()).toBeVisible({ timeout: 15_000 })
  await expect(bar).toBeHidden()

  await log.locator('.topic-head .topic-chip[data-topic="t1"]').last().click()
  await expect(bar.locator('.topic-chip')).toHaveText('t1 board-layout')
  await expect(bar).toContainText('running')
  await expect(to.locator('.topic-chip')).toHaveAttribute('data-topic', 't1')
  await expect(mine('layouts for the filter')).toBeVisible()
  await expect(mine('retries for the filter')).toHaveCount(0)
  // The bar names the topic, so no line of the view carries a chip.
  await expect(log.locator('.topic-chip')).toHaveCount(0)

  // A message from this view goes to its topic, also when the reply names another one. That
  // reply and its late result are counted in the bar, and do not show here.
  await say('keep going on this [fake:topic2]')
  await expect(mine('keep going on this')).toBeVisible()
  await expect(bar.locator('[data-news="t2"]')).toHaveText('+2 in t2', { timeout: 15_000 })
  await expect(log.locator('.topic-chip')).toHaveCount(0)
  await expect(log.locator('.msg.agent', { hasText: 'A prototyper compares the layouts.' }).last()).toBeVisible()
  await evidence(page, 'assistant-topic-filter')

  // The view stays with the assistant's tab.
  await page.keyboard.press('Meta+2')
  await expect(bar).toBeHidden()
  await expect(to).toBeHidden()
  await page.keyboard.press('Meta+1')
  await expect(bar).toBeVisible()
  await expect(mine('retries for the filter')).toHaveCount(0)

  await bar.locator('[data-news="t2"]').click()
  await expect(bar.locator('.topic-chip')).toHaveText('t2 retries')
  await expect(mine('retries for the filter')).toBeVisible()
  await expect(mine('layouts for the filter')).toHaveCount(0)

  await page.keyboard.press('Escape')
  await expect(bar).toBeHidden()
  await expect(to).toBeHidden()
  await expect(mine('layouts for the filter')).toBeVisible()
  await expect(mine('retries for the filter')).toBeVisible()

  await log.locator('.topic-head .topic-chip[data-topic="t1"]').last().click()
  await expect(mine('keep going on this')).toBeVisible()

  // A reload of the page keeps the view and the sent message in it.
  await page.reload()
  await assistant(page).click()
  await expect(bar.locator('.topic-chip')).toHaveText('t1 board-layout')
  await expect(to.locator('.topic-chip')).toHaveAttribute('data-topic', 't1')
  await expect(mine('keep going on this')).toBeVisible()
  await expect(mine('retries for the filter')).toHaveCount(0)

  // A reply shows in the view while it streams, and a late result of the topic shows in it.
  await say('a long answer [fake:stream]')
  await expect(mine('a long answer')).toBeVisible()
  const streaming = log.locator('.msg.agent.streaming')
  await expect(streaming).toContainText('Half of it')
  await expect(streaming).not.toContainText('[t1')
  await expect(log.locator('.msg.agent', { hasText: 'and the rest.' })).toBeVisible({ timeout: 15_000 })
  await expect(streaming).toHaveCount(0)
  // Every late line in the view is of its topic.
  const inView = log.locator('.msg.late')
  const seen = await inView.count()
  await say('one more comparison [fake:topic]')
  await expect(mine('one more comparison')).toBeVisible()
  await expect(inView).toHaveCount(seen + 1, { timeout: 15_000 })

  // Every message from the view goes to its topic: the composer offers no way to send with none.
  await expect(to.locator('button')).toHaveCount(0)
  await page.keyboard.press('Escape')
  // Back in the whole chat, the message sent from the view stays under its topic, although the
  // reply to it named another one.
  await expect(mine('keep going on this')).toHaveClass(/topic-tint-1/)
})

test('a clear of the assistant tab adds no second assistant chip (#chat-assistant-tab)', async ({ page }) => {
  await page.goto('/map/what')
  await assistant(page).click()
  await expect(assistant(page)).toHaveClass(/active/)
  const cleared = page.waitForResponse('**/api/convo/clear')
  await page.locator('#context-clear').evaluate((b: HTMLButtonElement) => b.click())
  await cleared
  // The old conversation goes to the menu. The assistant keeps its one pinned chip.
  await page.locator('#tab-more').click()
  await expect(page.locator('#tab-rows [data-pick^="assistant"]')).toHaveCount(1)
  await expect(page.locator('#tab-rows [data-pick="assistant"]')).toHaveCount(0)
  await expect(page.locator('#tab-chips .tab-chip[data-tab="assistant"]')).toHaveCount(0)
})
