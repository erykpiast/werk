// The cap of the tab strip (#chat-tabs-park): at most five chips, a busy tab is never parked,
// a strip over the cap parks down to five once a busy tab goes idle, and the last chip has no
// close control. Busy is made by a status event sent into the page's live channel, so no real
// agent runs. Assertions are on structure only.
import { expect, test, type Page } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.route('https://esm.sh/**', (route) => route.abort())
  await page.addInitScript(() => localStorage.clear())
  // A hook to send an event into the live channel as if the server had pushed it.
  await page.addInitScript(() => {
    const Native = window.EventSource
    const open: EventSource[] = []
    window.EventSource = class extends Native {
      constructor(url: string | URL, init?: EventSourceInit) {
        super(url, init)
        open.push(this)
      }
    }
    ;(window as any).__push = (type: string, data: object) => {
      for (const s of open) if (s.readyState !== 2) s.dispatchEvent(new MessageEvent(type, { data: JSON.stringify(data) }))
    }
  })
})

const chips = (page: Page) => page.locator('#tab-chips .tab-chip')
const names = async (page: Page) => (await chips(page).evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.tab))) as string[]
const status = (page: Page, convo: string, state: string) =>
  page.evaluate(([c, s]) => (window as any).__push('status', { convo: c, state: s }), [convo, state])

/** Press "+" and wait until the fork is the focused tab. Returns its name. */
async function fork(page: Page) {
  const was = await page.locator('.tab-chip.active').getAttribute('data-tab')
  await page.locator('#tab-add').click()
  await expect(page.locator('.tab-chip.active')).not.toHaveAttribute('data-tab', was!)
  return (await page.locator('.tab-chip.active').getAttribute('data-tab'))!
}

test('the strip holds five chips at most, and the menu still lists every conversation (#chat-tabs-park)', async ({ page }) => {
  await page.goto('/map/what')
  await expect(chips(page)).toHaveCount(1)
  const made = ['main']
  for (let i = 0; i < 6; i++) made.push(await fork(page))
  await expect(chips(page)).toHaveCount(5)
  // The least recently touched tabs were parked, the newest stay.
  expect(await names(page)).toEqual(made.slice(-5))
  await page.locator('#tab-more').click()
  await expect(page.locator('#tab-rows [data-pick]')).toHaveCount(7)
})

test('a busy tab is never parked, and the strip parks down to five once a busy tab goes idle (#chat-tabs-park)', async ({ page }) => {
  await page.goto('/map/what')
  const made = ['main']
  for (let i = 0; i < 4; i++) made.push(await fork(page))
  await expect(chips(page)).toHaveCount(5)

  // Every tab is busy: a turn running, a turn writing, and an ask open.
  await status(page, made[0], 'running')
  await status(page, made[1], 'writing')
  await status(page, made[2], 'asking')
  await status(page, made[3], 'thinking')
  await status(page, made[4], 'running')
  const sixth = await fork(page)
  // No tab is idle, so the strip runs over the cap and parks nothing.
  await expect(chips(page)).toHaveCount(6)
  expect(await names(page)).toEqual([...made, sixth])

  // The second tab finishes: the cap check runs again and parks the tab that went idle.
  await status(page, made[1], 'idle')
  await expect(chips(page)).toHaveCount(5)
  expect(await names(page)).toEqual([made[0], made[2], made[3], made[4], sixth])
})

test('the last chip has no close control, and a close parks that tab at once (#chat-tabs-park)', async ({ page }) => {
  await page.goto('/map/what')
  await expect(chips(page)).toHaveCount(1)
  await expect(page.locator('#tab-chips .tab-close')).toHaveCount(0)

  await fork(page)
  await expect(page.locator('#tab-chips .tab-close')).toHaveCount(2)
  const first = (await names(page))[0]
  await page.locator(`.tab-chip[data-tab="${first}"]`).hover()
  await page.locator(`.tab-close[data-close="${first}"]`).click()
  await expect(chips(page)).toHaveCount(1)
  await expect(page.locator('#tab-chips .tab-close')).toHaveCount(0)
  // Parked, not closed: the menu still lists it.
  await page.locator('#tab-more').click()
  await expect(page.locator(`#tab-rows [data-pick="${first}"]`)).toHaveCount(1)
})
