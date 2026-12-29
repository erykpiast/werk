// The run map and its drawers in a real browser. See #ui-board. The fixture run holds no agent
// session, so the steps with sessions get their rows from a routed answer; the server and its
// files stay as they are.
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

const EVIDENCE = join(import.meta.dirname, 'evidence')
mkdirSync(EVIDENCE, { recursive: true })
const evidence = (page: Page, name: string) => page.screenshot({ path: join(EVIDENCE, `${name}.png`) })

const writer = (n: number) => ({
  id: n,
  step: 'plan.bodies',
  name: `body-writer-${n}`,
  role: 'Body writer',
  build: 'demo@1',
  startedAt: '2026-10-03T08:00:00.000Z',
  endedAt: '2026-10-03T08:01:00.000Z',
  ms: 60_000,
  state: 'ok',
  costUsd: 1,
  turns: 3,
  wrote: ['demo/01'],
})

test.beforeEach(async ({ page }) => {
  await page.route('**/api/chat', (route) => route.abort())
  await page.route('https://esm.sh/**', (route) => route.abort())
  await page.addInitScript(() => localStorage.clear())
  await page.route(/\/api\/run\/step\?.*step=plan\.bodies/, (route) =>
    route.fulfill({ json: { step: 'plan.bodies', sessions: [writer(1), writer(2)] } }),
  )
  await page.route(/\/api\/run\/session\?/, (route) =>
    route.fulfill({
      json: { session: writer(2), transcript: { log: [{ text: 'wrote the ticket' }], cut: 0, wrote: ['demo/01'] } },
    }),
  )
  await page.goto('/')
  await page.locator('#view-toggle').getByRole('button', { name: 'Board' }).click()
})

const drawer = (page: Page) => page.locator('#ticket-drawer')

test('the map holds every step, and a box opens its drawer under it', async ({ page }) => {
  await expect(page.locator('.runmap .mbox')).toHaveCount(30)
  await expect(page.locator('.runnow')).toContainText('Waits for you')
  await page.locator('.mbox[data-node="plan.bodies"]').click()
  await expect(drawer(page).locator('.td-head h2')).toHaveText('Body writers')
  await expect(page).toHaveURL(/at=plan\.bodies/)
  await expect(drawer(page).locator('tr[data-item]')).toHaveCount(2)
  await evidence(page, 'run-step')
})

test('on a short page the drawer is large, the map is a teaser, and the teaser closes the drawer', async ({ page }) => {
  await page.locator('.mbox[data-node="plan.bodies"]').click()
  const teaser = page.locator('.teaser', { hasText: 'run map' })
  await expect(teaser).toBeVisible()
  await expect(page.locator('.runmap')).toHaveCount(0)
  // The size button makes it small again: the map is back above the drawer.
  await drawer(page).locator('[data-big="1"]').click()
  await expect(page.locator('.runmap')).toBeVisible()
  await drawer(page).locator('[data-big="1"]').click()
  await teaser.click()
  await expect(drawer(page).locator('.td-head')).toHaveCount(0)
  await expect(page.locator('.runmap')).toBeVisible()
  await expect(page).not.toHaveURL(/at=/)
})

test('a row opens a drawer at the right, which can take the whole width; Escape closes one level at a time', async ({ page }) => {
  await page.locator('.mbox[data-node="plan.bodies"]').click()
  await drawer(page).locator('tr[data-item="s2"]').click()
  const side = drawer(page).locator('.rdraw[data-level="2"]')
  await expect(side.locator('h2')).toHaveText('Body writer 2')
  await expect(side).toContainText('wrote the ticket')
  await expect(side.locator('.refs')).toContainText('demo/01')
  await expect(drawer(page).locator('.split>.dr-left')).toBeVisible()
  await side.locator('[data-big="2"]').click()
  await expect(drawer(page).locator('.split>.dr-left')).toBeHidden()
  await drawer(page).locator('.teaser.vert[data-close="2"]').click()
  await expect(side).toHaveCount(0)
  await drawer(page).locator('tr[data-item="s2"]').press('Enter')
  await expect(side).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(side).toHaveCount(0)
  await expect(drawer(page).locator('.td-head h2')).toHaveText('Body writers')
  await page.keyboard.press('Escape')
  await expect(drawer(page).locator('.td-head')).toHaveCount(0)
})

test('the address holds the drawers, so a reload shows the same view (#ui-board-address)', async ({ page }) => {
  await page.goto('/board?run=demo&at=plan.bodies&item=s2')
  await expect(drawer(page).locator('.rdraw h2')).toHaveText('Body writer 2')
  await page.reload()
  await expect(drawer(page).locator('.rdraw h2')).toHaveText('Body writer 2')
})

test('a ticket opens under a short board, and large leaves one line of the board', async ({ page }) => {
  await page.locator('.mbox[data-node="build.tickets"]').click()
  await page.locator('.tcard[data-ticket="demo/01"]').click()
  await expect(drawer(page).locator('.boardmini')).toBeVisible()
  await expect(drawer(page).locator('.tdraw .td-head h2')).toBeVisible()
  await drawer(page).locator('.tdraw [data-big="2"]').click()
  await expect(drawer(page).locator('.boardmini')).toHaveCount(0)
  await drawer(page).locator('.teaser', { hasText: 'board' }).click()
  await expect(drawer(page).locator('.tdraw')).toHaveCount(0)
  await expect(drawer(page).locator('.bcol')).toHaveCount(5)
})

test('a parked box and a waiting box do not look the same', async ({ page }) => {
  await page.locator('.mbox[data-node="build.tickets"]').click()
  const look = (state: string) =>
    page.evaluate((st) => {
      const el = document.createElement('span')
      el.className = `s-${st} sico`
      document.querySelector('#ticket-drawer')!.append(el)
      const css = getComputedStyle(el)
      const out = `${css.backgroundColor} ${css.borderColor}`
      el.remove()
      return out
    }, state)
  expect(await look('you')).not.toBe(await look('wait'))
})
