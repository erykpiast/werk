// The cap of the tab strip (#chat-tabs-park): at most five chips, a busy tab is never parked,
// a strip over the cap parks down to five once a busy tab goes idle. Every chip has a close
// control, also the last one: only the assistant's pinned chip has none. Busy is made by a status event sent into the page's live channel, so no real
// agent runs. Assertions are on structure only.
import { expect, test, type Page } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.route('https://esm.sh/**', (route) => route.abort())
  // Once per page, not on each load: a test reloads and reads what the strip saved.
  await page.addInitScript(() => {
    if (sessionStorage.getItem('cleared')) return
    localStorage.clear()
    sessionStorage.setItem('cleared', '1')
  })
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
  // The specs share one server, so the menu can also list what an earlier spec made.
  for (const name of made) await expect(page.locator(`#tab-rows [data-pick="${name}"]`)).toHaveCount(1)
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

test('every chip but the assistant\'s closes, the last one too, and a close parks that tab at once (#chat-tabs-park)', async ({ page }) => {
  const assistant = page.locator('#tab-pinned .tab-chip.assistant')
  const close = async (name: string) => {
    await page.locator(`.tab-chip[data-tab="${name}"]`).hover()
    await page.locator(`.tab-close[data-close="${name}"]`).click()
  }
  await page.goto('/map/what')
  await expect(chips(page)).toHaveCount(1)
  await expect(page.locator('#tab-chips .tab-close')).toHaveCount(1)

  // The only chip beside the assistant closes, and the assistant takes the focus.
  await close('main')
  await expect(chips(page)).toHaveCount(0)
  await expect(assistant).toHaveClass(/active/)
  await expect(page.locator('#tab-pinned .tab-close')).toHaveCount(0)
  // Parked, not closed: the menu still opens and lists it, also when it is the only one.
  await page.locator('#tab-more').click()
  await expect(page.locator('#tab-rows [data-pick="main"]')).toHaveCount(1)
  await page.locator('#tab-more').click()

  // A reload keeps the empty strip: it does not bring `main` back.
  await page.reload()
  await expect(assistant).toHaveClass(/active/)
  await expect(chips(page)).toHaveCount(0)

  // With several chips, a close of one that is not focused leaves the focus alone.
  await page.locator('#tab-more').click()
  await page.locator('#tab-rows [data-pick="main"]').click()
  await expect(page.locator('.tab-chip[data-tab="main"]')).toHaveClass(/active/)
  const second = await fork(page)
  await expect(page.locator('#tab-chips .tab-close')).toHaveCount(2)
  await close('main')
  await expect(chips(page)).toHaveCount(1)
  await expect(page.locator(`.tab-chip[data-tab="${second}"]`)).toHaveClass(/active/)
  await close(second)
  await expect(chips(page)).toHaveCount(0)
  await expect(assistant).toHaveClass(/active/)
})
