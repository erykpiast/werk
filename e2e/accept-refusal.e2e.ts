// #ui-accept-refusal: a ✓ that the server refuses for a missing fact sends the refusal to the
// chat tab in use, and shows no warning. The fixture map holds no pending proposal, so each
// test puts a ✓ button on the page and answers the accept route itself. The page script reads
// a ✓ by delegation, so an added button runs the same code as one drawn on a card. /api/chat
// is answered here too: a real turn would pin `main` to this place for the specs after it.
import { expect, test, type Page } from '@playwright/test'
import { join } from 'node:path'

const REFUSAL = 'this change would leave the decided card "g" missing a fact:\n  - no kill criterion is on record'

async function withAcceptAnswer(page: Page, answer: object, chat: { status: number; body: object } = { status: 200, body: { ok: true } }) {
  const sent: Array<{ text: string; convo: string }> = []
  const dialogs: string[] = []
  page.on('dialog', (d) => {
    dialogs.push(d.message())
    void d.accept()
  })
  await page.route('https://esm.sh/**', (route) => route.abort())
  await page.route('**/api/change/accept', (route) => route.fulfill({ status: 400, json: answer }))
  await page.route('**/api/chat', (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    sent.push(route.request().postDataJSON())
    return route.fulfill({ status: chat.status, json: chat.body })
  })
  await page.goto('/')
  await expect(page.locator('#sections .home-top h2').first()).toHaveText('Fixture map')
  await page.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', '<button id="test-accept" data-accept-change="g">✓</button>')
  })
  return { sent, dialogs }
}

test('a refusal for a missing fact goes to the chat tab in use and shows no warning', async ({ page }) => {
  const { sent, dialogs } = await withAcceptAnswer(page, { ok: false, error: REFUSAL, refusal: true })
  await page.locator('#test-accept').click()
  await expect.poll(() => sent.length).toBe(1)
  expect(sent[0].text).toContain('#g')
  expect(sent[0].text).toContain('no kill criterion is on record')
  expect(sent[0].convo).toBeTruthy()
  expect(dialogs).toEqual([])
  await expect(page.locator('#test-accept')).toBeEnabled()
  await page.screenshot({ path: join(import.meta.dirname, 'evidence', 'accept-refusal.png'), fullPage: true })
})

test('a refusal that the chat refuses too shows the warning with the refusal text', async ({ page }) => {
  const { sent, dialogs } = await withAcceptAnswer(
    page,
    { ok: false, error: REFUSAL, refusal: true },
    { status: 400, body: { ok: false, error: 'the agent is gone' } },
  )
  await page.locator('#test-accept').click()
  await expect.poll(() => dialogs.length).toBe(1)
  expect(sent).toHaveLength(1)
  expect(dialogs[0]).toContain('werk could not accept g')
  expect(dialogs[0]).toContain('no kill criterion is on record')
})

test('an error that is not a refusal keeps the warning and sends nothing to the chat', async ({ page }) => {
  const { sent, dialogs } = await withAcceptAnswer(page, { ok: false, error: '"g" has no pending proposal.' })
  await page.locator('#test-accept').click()
  await expect.poll(() => dialogs.length).toBe(1)
  expect(dialogs[0]).toContain('has no pending proposal')
  expect(sent).toEqual([])
})
