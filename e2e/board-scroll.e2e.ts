// #ui-board: the board redraws every few seconds. A redraw keeps the place a person scrolled to:
// the page, each column, the columns sideways, and every box in the open drawer that scrolls.
// The data is made long here, in the answers the page reads; the server and its files stay as they are.
import { expect, test, type Page } from '@playwright/test'

test.use({ viewport: { width: 1300, height: 500 } })

const lines = (n: number, what: string) => Array.from({ length: n }, (_, i) => `${what} ${i + 1}`)
const BRIEF = lines(60, 'A long line of the brief, number').join('\n\n')

/** One row of the ticket with more columns than the drawer is wide, and a red check with an output. */
const PIPE = (() => {
  const boxes = lines(8, 'check').map((label, i) => ({
    key: i ? `c${i}` : 'impl',
    label,
    state: i === 1 ? 'fail' : 'pass',
    ms: 1000,
    detail: { kind: 'check', cmd: 'make test', code: i === 1 ? 1 : 0, outputFile: `out-${i}.txt` },
    ...(i === 1 ? { fail: { gate: 'test', why: 'exit 1' } } : {}),
  }))
  const columns = boxes.map((b) => ({ title: b.label, keys: [b.key] }))
  return { attempts: [{ n: 1, passes: [{ pass: 1, green: false, boxes, columns, notes: [], report: 'r1' }] }] }
})()

const HELDOUT = {
  label: 'final-1',
  startedAt: '2026-10-03T10:00:00.000Z',
  endedAt: '2026-10-03T10:10:00.000Z',
  steps: lines(40, 'step').map((title, i) => ({
    id: `01.${i + 1}`,
    ticket: 'demo/01',
    title,
    text: lines(80, 'Given').join('\n'),
    state: 'pass',
    files: ['output.txt'],
  })),
}

test.beforeEach(async ({ page }) => {
  await page.route('**/api/chat', (route) => route.abort())
  await page.route('https://esm.sh/**', (route) => route.abort())
  await page.addInitScript(() => localStorage.clear())
  // The page draws a part again only when it changed, so each read brings a new title and note.
  let read = 0
  await page.route(/\/api\/run\/map\?/, async (route) => {
    const res = await route.fetch()
    const data = await res.json()
    data.stages[0].note = `read ${++read}`
    await route.fulfill({ response: res, json: data })
  })
  await page.route('**/api/board', async (route) => {
    const res = await route.fetch()
    const data = await res.json()
    const done = data.tickets.find((t: { id: string }) => t.id === 'demo/01')
    for (const t of data.tickets) t.text = { ...t.text, body: BRIEF }
    for (let i = 10; i < 40; i++) {
      data.tickets.push({ ...done, id: `long/${i}`, title: `Ticket ${i}` })
      data.columns.done.push(`long/${i}`)
    }
    data.tickets.find((t: { id: string }) => t.id === 'long/10').title = `Read ${++read}`
    await route.fulfill({ response: res, json: data })
  })
  await page.route(/\/api\/ticket\/log\?/, (route) =>
    route.fulfill({ json: { lines: lines(200, 'log line').map((text) => ({ text })), offset: 200 } }),
  )
  await page.route(/\/api\/ticket\/pipeline\?/, (route) => route.fulfill({ json: PIPE }))
  await page.route(/\/api\/ticket\/step-output\?/, (route) => route.fulfill({ json: { text: lines(200, 'output').join('\n') } }))
  // A report with a recording of the screen: the pictures are read again on each new element.
  await page.route(/\/api\/ticket\/report\?/, (route) => route.fulfill({ json: { text: 'The screens.', files: ['one.png', 'two.png'] } }))
  await page.route(/\/api\/ticket\/report-file\?/, (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      headers: { 'cache-control': 'no-store' },
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900"><rect width="600" height="900"/></svg>',
    }),
  )
  await page.route(/\/api\/plan\/log\?/, (route) =>
    route.fulfill({
      json: { lines: lines(200, 'plan line').map((text) => ({ text, step: 'spec' })), spec: lines(60, 'Spec line').join('\n\n') },
    }),
  )
  await page.route(/\/api\/plan\/heldout\?/, (route) => route.fulfill({ json: { heldout: HELDOUT } }))
  await page.route(/\/api\/plan\/heldout-file\?/, (route) => route.fulfill({ body: lines(100, 'held-out output').join('\n') }))
  await page.goto('/')
  await page.locator('#view-toggle').getByRole('button', { name: 'Board' }).click()
  await page.locator('.mbox[data-node="build.tickets"]').click()
  await expect(page.locator('.tcard[data-ticket="long/39"]')).toHaveCount(1)
})

/** An opened drawer scrolls itself into view, smoothly: wait until the page stands still. */
async function settled(page: Page) {
  let last = Number.NaN
  await expect
    .poll(
      async () => {
        const was = last
        last = await page.locator('.left').evaluate((el) => el.scrollTop)
        return last === was
      },
      { intervals: [250] },
    )
    .toBe(true)
}

/** Scroll each box, by the selector and the axis that names it, and give the places reached. */
async function scrollAll(page: Page, boxes: Record<string, 'top' | 'left'>) {
  const at: Record<string, number> = {}
  for (const [selector, axis] of Object.entries(boxes)) {
    at[selector] = await page.locator(selector).evaluate((el, side) => {
      if (side === 'top') el.scrollTop = Math.floor((el.scrollHeight - el.clientHeight) * 0.8)
      else el.scrollLeft = Math.floor((el.scrollWidth - el.clientWidth) * 0.8)
      return side === 'top' ? el.scrollTop : el.scrollLeft
    }, axis)
    // A box with nothing to scroll would pass every check below and prove nothing.
    expect(at[selector], `${selector} scrolls`).toBeGreaterThan(20)
  }
  return at
}

const placesOf = async (page: Page, boxes: Record<string, 'top' | 'left'>) => {
  const at: Record<string, number> = {}
  for (const [selector, axis] of Object.entries(boxes)) {
    at[selector] = await page.locator(selector).evaluate((el, side) => (side === 'top' ? el.scrollTop : el.scrollLeft), axis)
  }
  return at
}

/** Wait for the board's own periodic read, the redraw, and the reads that redraw starts. */
async function refresh(page: Page, part = '#ticket-drawer .bcols') {
  await page.locator(part).evaluate((el) => (el.dataset.old = '1'))
  await expect(page.locator(`${part}:not([data-old])`)).toHaveCount(1, { timeout: 8000 })
  await page.waitForTimeout(400)
}

test('a refresh keeps the scroll of the page, of a column and of the columns sideways', async ({ page }) => {
  await settled(page)
  const boxes = { '.left': 'top', '.bcards[data-col="done"]': 'top', '#ticket-drawer .bcols': 'left' } as const
  const before = await scrollAll(page, boxes)
  await refresh(page)
  expect(await placesOf(page, boxes)).toEqual(before)
})

test('a refresh keeps the scroll of an open building ticket: page, column, log, passes and check output', async ({ page }) => {
  await page.locator('.tcard[data-ticket="demo/02"]').click()
  await expect(page.locator('#ticket-drawer .td-pre')).toContainText('output 200')
  await expect(page.locator('#ticket-drawer .td-log')).toContainText('log line 200')
  await settled(page)
  const boxes = {
    '.left': 'top',
    '.bcards[data-col="done"]': 'top',
    '#ticket-drawer .td-log': 'top',
    '#ticket-drawer .pipe': 'left',
    '#ticket-drawer .td-pre': 'top',
  } as const
  const before = await scrollAll(page, boxes)
  await refresh(page)
  expect(await placesOf(page, boxes)).toEqual(before)
  // Another box of the pass is another output: it starts at its top.
  await page.locator('#ticket-drawer .box[data-k="c2"]').click()
  await expect(page.locator('#ticket-drawer .td-pre')).toContainText('output 200')
  expect(await page.locator('#ticket-drawer .td-pre').evaluate((el) => el.scrollTop)).toBe(0)
  // The report has its own tab, and a refresh keeps the place in it.
  await page.locator('#ticket-drawer .dtab[data-dtab="report"]').click()
  await expect
    .poll(() =>
      page
        .locator('#ticket-drawer .tv-artifacts img')
        .last()
        .evaluate((el: HTMLImageElement) => el.naturalHeight),
    )
    .toBe(900)
  await settled(page)
  const report = await scrollAll(page, { '.left': 'top' })
  await refresh(page)
  expect(await placesOf(page, { '.left': 'top' })).toEqual(report)
})

test('a refresh keeps the scroll of the step drawers: page, planner log, spec and held-out boxes', async ({ page }) => {
  const drawer = page.locator('#ticket-drawer')
  await page.goto('/board?run=demo&at=plan')
  await expect(drawer.locator('.td-log')).toContainText('plan line 200')
  await settled(page)
  const log = { '.left': 'top', '#ticket-drawer .td-log': 'top' } as const
  let before = await scrollAll(page, log)
  await refresh(page, '#ticket-drawer .td-head')
  expect(await placesOf(page, log)).toEqual(before)

  await page.goto('/board?run=demo&at=plan.spec')
  await expect(drawer.locator('.dr-spec')).toContainText('Spec line 60')
  await settled(page)
  before = await scrollAll(page, { '.left': 'top' })
  await page.waitForTimeout(6000)
  expect(await placesOf(page, { '.left': 'top' })).toEqual(before)

  await page.goto('/board?run=demo&at=val.run&filter=all&item=h01.1')
  await expect(drawer.locator('[data-ho-out]')).toContainText('held-out output 100')
  await settled(page)
  const heldout = {
    '.left': 'top',
    '#ticket-drawer .dr-scroll': 'top',
    '#ticket-drawer .rbody': 'top',
    '#ticket-drawer [data-ho-out]': 'top',
  } as const
  before = await scrollAll(page, heldout)
  await page.waitForTimeout(6000)
  expect(await placesOf(page, heldout)).toEqual(before)
})
