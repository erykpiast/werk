// What agents wait for shows in the assistant tab (#chat-approval), against a real server and
// the fake claude: a request of another tab is listed with its conversation and since when,
// answered there, and marks its tab also after a reload (#chat-tabs-signal). Assertions are on
// structure only; the screenshot is evidence.
import { expect, test, type Page } from '@playwright/test'
import { join } from 'node:path'

const EVIDENCE = join(import.meta.dirname, 'evidence')
const evidence = (page: Page, name: string) => page.screenshot({ path: join(EVIDENCE, `${name}.png`), fullPage: true })

test.beforeEach(async ({ page }) => {
  await page.route('https://esm.sh/**', (route) => route.abort())
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('cleared')) localStorage.clear()
    sessionStorage.setItem('cleared', '1')
  })
})

/** The server is shared by every spec: a question another spec left open is declined first. */
async function declineOpen(page: Page) {
  await page.evaluate(async () => {
    const { open } = await (await fetch('/api/ask/open')).json()
    for (const a of open)
      await fetch('/api/ask/answer', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: a.id, decision: 'deny' }),
      })
  })
  await expect(page.locator('#asks')).toBeHidden()
}

const chip = (page: Page, name: string) => page.locator(`.tab-chip[data-tab="${name}"]`)

/** A new tab that sends one message. Gives the tab's name. */
async function tabThatSays(page: Page, text: string) {
  const active = page.locator('.tab-chip.active')
  const was = await active.getAttribute('data-tab')
  await page.locator('#tab-add').click()
  await expect(active).not.toHaveAttribute('data-tab', was!)
  const name = (await active.getAttribute('data-tab'))!
  await page.locator('#chat-input').fill(text)
  await page.locator('#chat-input').press('Enter')
  return name
}

test('a permission question and a question of other tabs are answered in the assistant tab', async ({ page }) => {
  await page.goto('/map/what')
  await expect(chip(page, 'assistant')).toBeVisible()
  await declineOpen(page)

  const cards = page.locator('#asks .ask')
  const first = await tabThatSays(page, '[fake:ask] run a call')
  await expect(cards).toHaveCount(1)
  const second = await tabThatSays(page, '[fake:question] which rule?')
  // A normal tab lists its own request alone.
  await expect(cards).toHaveCount(1)
  await expect(cards.locator('.ask-go')).toHaveCount(0)

  await chip(page, 'assistant').click()
  await expect(cards).toHaveCount(2)
  const permission = cards.filter({ has: page.locator(`[data-go="${first}"]`) })
  const question = cards.filter({ has: page.locator(`[data-go="${second}"]`) })
  await expect(permission.locator('.ask-head')).toHaveText('Bash wants to run.')
  await expect(question.locator('.ask-head')).toHaveText('Asks a question.')
  await expect(permission.locator('.ask-since')).toHaveText(/^since \d\d:\d\d · under 1 min$/)
  // The oldest is at the bottom, so a new request never moves a button already shown.
  expect((await permission.boundingBox())!.y).toBeGreaterThan((await question.boundingBox())!.y)
  for (const name of [first, second, 'assistant']) await expect(chip(page, name)).toHaveClass(/waiting/)

  // The keys answer only a request of the tab in view.
  await page.keyboard.press('Escape')
  await page.keyboard.press('Meta+Enter')
  await expect(cards).toHaveCount(2)
  await evidence(page, 'request-list')

  // The marks come from the list, so a reload keeps them.
  await page.reload()
  await chip(page, 'assistant').click()
  await expect(cards).toHaveCount(2)
  await expect(chip(page, first)).toHaveClass(/waiting/)

  // A half-typed answer keeps its focus while another card changes.
  const typed = question.locator('.ask-other-input')
  await typed.fill('Retry twice')
  await permission.getByRole('button', { name: 'Allow once' }).click()
  await expect(cards).toHaveCount(1)
  await expect(typed).toHaveValue('Retry twice')
  await expect(chip(page, first)).not.toHaveClass(/waiting/)

  await question.getByRole('button', { name: 'Submit answer' }).click()
  await expect(page.locator('#asks')).toBeHidden()
  await expect(chip(page, second)).not.toHaveClass(/waiting/)
  await expect(chip(page, 'assistant')).not.toHaveClass(/waiting/)
})

test('the name on a request opens the tab that asks', async ({ page }) => {
  await page.goto('/map/what')
  await expect(chip(page, 'assistant')).toBeVisible()
  await declineOpen(page)
  const name = await tabThatSays(page, '[fake:ask] run a call')
  await expect(page.locator('#asks .ask')).toHaveCount(1)
  await chip(page, 'assistant').click()
  await page.locator(`#asks [data-go="${name}"]`).click()
  await expect(chip(page, name)).toHaveClass(/active/)
  await page.locator('#asks').getByRole('button', { name: 'Deny' }).click()
  await expect(page.locator('#asks')).toBeHidden()
})
