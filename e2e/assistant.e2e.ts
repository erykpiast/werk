// The assistant tab against a real server and the fake claude: its chip is pinned first in a
// colour of its own, Cmd+1 selects it, it has no close control and stays out of the menu
// (#chat-assistant-tab); each reply block and each late subagent result shows its topic chip
// (#chat-assistant-topics). Assertions are on structure only; the screenshot is evidence.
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

test('a reply block and a late subagent result show their topic chip (#chat-assistant-topics)', async ({ page }) => {
  await page.goto('/map/what')
  await assistant(page).click()
  await expect(assistant(page)).toHaveClass(/active/)
  await page.locator('#chat-input').fill('compare two board layouts [fake:topic]')
  await page.locator('#chat-input').press('Enter')
  const log = page.locator('.chat-log:not([hidden])')
  const reply = log.locator('.msg.agent', { hasText: 'A prototyper compares the layouts.' })
  await expect(reply).toBeVisible({ timeout: 15_000 })
  await expect(reply.locator('.topic-chip')).toHaveText('t1 board-layout')
  await expect(reply).not.toContainText('[t1')
  const late = log.locator('.msg.late')
  await expect(late).toContainText('compare layouts', { timeout: 15_000 })
  await expect(late.locator('.topic-chip')).toHaveAttribute('data-topic', 't1')
  // The same topic has the same colour on the reply and on the late result.
  await expect(late.locator('.topic-chip')).toHaveClass(/topic-c1/)
  await expect(reply.locator('.topic-chip')).toHaveClass(/topic-c1/)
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
  const lates = log.locator('.msg.late .topic-chip[data-topic="t1"]')
  const before = await lates.count()
  await say('layouts for the filter [fake:topic]')
  await expect(lates).toHaveCount(before + 1, { timeout: 15_000 })
  await say('retries for the filter [fake:topic2]')
  await expect(log.locator('.msg.late .topic-chip[data-topic="t2"]').last()).toBeVisible({ timeout: 15_000 })
  await expect(bar).toBeHidden()

  await log.locator('.msg.agent .topic-chip[data-topic="t1"]').last().click()
  await expect(bar.locator('.topic-chip')).toHaveText('t1 board-layout')
  await expect(bar).toContainText('running')
  await expect(to.locator('.topic-chip')).toHaveAttribute('data-topic', 't1')
  await expect(mine('layouts for the filter')).toBeVisible()
  await expect(mine('retries for the filter')).toHaveCount(0)
  await expect(log.locator('.topic-chip[data-topic="t2"]')).toHaveCount(0)

  // A message from this view goes to its topic, also when the reply names another one. That
  // reply and its late result are counted in the bar, and do not show here.
  await say('keep going on this [fake:topic2]')
  await expect(mine('keep going on this')).toBeVisible()
  await expect(bar.locator('[data-news="t2"]')).toHaveText('+2 in t2', { timeout: 15_000 })
  await expect(log.locator('.topic-chip[data-topic="t2"]')).toHaveCount(0)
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

  await log.locator('.msg.agent .topic-chip[data-topic="t1"]').last().click()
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
  const seen = await lates.count()
  await say('one more comparison [fake:topic]')
  await expect(mine('one more comparison')).toBeVisible()
  await expect(lates).toHaveCount(seen + 1, { timeout: 15_000 })

  // With the topic off the composer, a message goes with none, and the whole chat returns.
  await to.locator('.tt-x').click()
  await expect(to).toBeHidden()
  await expect(bar).toBeVisible()
  await say('something new')
  await expect(bar).toBeHidden()
  await expect(mine('something new')).toBeVisible()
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
