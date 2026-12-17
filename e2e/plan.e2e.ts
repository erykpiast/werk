import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { accepted, added, AT, expect, shoot, startWerk, test as base, type Werk, writeProject } from './support/fixture.ts'

const event = (type: string, fields: Record<string, unknown>) => ({ type, at: AT, actor: 'fixture', ...fields })
const planned = (id: string, title: string) => event('board:planned', { id, title, blockedBy: [] })
const moved = (id: string, to: string, maker: string) => event('board:moved', { id, to, maker, reason: '' })
const target = event('board:target-set', { path: '/tmp' })
const planStarted = (plan: string, subtree: string, pid: number) => event('board:plan-started', { plan, subtree, pid, commit: 'abc' })
const runStarted = (subtree: string, pid: number, plan: string) =>
  event('board:run-started', { run: `${subtree}.r1`, subtree, pid, commit: 'abc', plan })
/** A process that no machine holds. */
const DEAD = 999_999_999

/** A real decided card: added, accepted, a kill criterion, then decided. */
const decided = (id: string, parent: string) => [
  added(id, `Card ${id} is decided`, parent, { why: 'It is settled.', who: 'me' }),
  accepted(id),
  event('map:kill-added', {
    id,
    form: 'revisit',
    source: '',
    metric: '',
    threshold: '',
    window: '',
    minSample: 0,
    text: '',
    reason: '',
    reviewDate: '',
    fallback: '',
  }),
  event('map:status-set', { id, status: 'decided' }),
]

const TICKET = `title: One
cites: shop
blocked_by:
stories: 1
touches: board view

## What to build

Show it.

## Acceptance criteria

- [ ] It shows.

## Checks

- \`make test\`
`

/** A project with a map, a board log, and for the subtree \`shop\` a ticket folder. */
const project = (map: Record<string, unknown>[], board: Record<string, unknown>[]) => (dir: string) => {
  writeProject(dir, [
    event('map:root-added', { id: 'what', title: 'What', why: 'w' }),
    event('map:root-added', { id: 'how', title: 'How', why: 'h' }),
    ...map,
  ])
  writeFileSync(join(dir, '.werk', 'board.jsonl'), `${board.map((e) => JSON.stringify(e)).join('\n')}\n`)
  const tickets = join(dir, '.werk', 'plan', 'shop', 'tickets')
  mkdirSync(tickets, { recursive: true })
  writeFileSync(join(tickets, '01-one.md'), TICKET)
}

/** A live process in a group of its own, which a stop must end. It starts with the servers, so that listing the tests starts nothing. */
let WORKER = 0

let grey: Awaited<ReturnType<typeof startWerk>>
let ready: Awaited<ReturnType<typeof startWerk>>
let running: Awaited<ReturnType<typeof startWerk>>
let gone: Awaited<ReturnType<typeof startWerk>>
const test = base.extend<{ grey: Werk; ready: Werk; running: Werk; gone: Werk }>({
  // biome-ignore lint/correctness/noEmptyPattern: Playwright reads the fixtures that a function needs from its first parameter, which must be an object pattern.
  grey: async ({}, use) => use(grey.werk),
  // biome-ignore lint/correctness/noEmptyPattern: Playwright reads the fixtures that a function needs from its first parameter, which must be an object pattern.
  ready: async ({}, use) => use(ready.werk),
  // biome-ignore lint/correctness/noEmptyPattern: Playwright reads the fixtures that a function needs from its first parameter, which must be an object pattern.
  running: async ({}, use) => use(running.werk),
  // biome-ignore lint/correctness/noEmptyPattern: Playwright reads the fixtures that a function needs from its first parameter, which must be an object pattern.
  gone: async ({}, use) => use(gone.werk),
})
test.beforeAll(async () => {
  const worker = spawn('sleep', ['120'], { detached: true, stdio: 'ignore' })
  worker.unref()
  WORKER = worker.pid as number
  const shop = decided('shop', 'what')
  ;[grey, ready, running, gone] = await Promise.all([
    // An open card below the subtree keeps Build grey.
    startWerk(project([...shop, added('shop-open', 'An undecided card below the shop', 'shop'), accepted('shop-open')], [target])),
    // A subtree with an unfinished ticket offers Resume.
    startWerk(project(shop, [target, planned('shop/01', 'Show it')])),
    // A plan whose process lives and whose run builds a ticket.
    startWerk(
      project(shop, [
        target,
        planStarted('plan-shop', 'shop', WORKER),
        runStarted('shop', WORKER, 'plan-shop'),
        planned('shop/01', 'Show it'),
        moved('shop/01', 'building', 'trigger'),
      ]),
    ),
    // A plan whose process is gone and wrote no end.
    startWerk(project(shop, [target, planStarted('plan-shop', 'shop', DEAD), planned('shop/01', 'Show it')])),
  ])
})
test.afterAll(async () => {
  await Promise.all([grey.stop(), ready.stop(), running.stop(), gone.stop()])
  try {
    process.kill(-WORKER, 'SIGKILL')
  } catch {
    // A stop ended it already.
  }
})

test('Build is grey on a card whose subtree holds an open card, and the control names it', async ({ page, grey }) => {
  await page.goto(`${grey.url}/map/shop`)
  const control = page.locator('[data-build-control="shop"]')
  await expect(control.locator('[data-build]')).toBeDisabled()
  await expect(control.locator('[data-build]')).toHaveText('Build')
  await expect(control.locator('[data-text="build-reason"]')).toHaveText('Blocked by an open card: #shop-open')
  await shoot(page, 'build grey with an open card')
})

test('a subtree with unfinished tickets shows Resume and no Restart', async ({ page, ready }) => {
  await page.goto(`${ready.url}/map/shop`)
  await expect(page.locator('[data-build="shop"]')).toHaveText('Resume')
  await expect(page.locator('[data-build="shop"]')).toBeEnabled()
  await expect(page.getByText('Restart')).toHaveCount(0)
})

test('a press that the core refuses shows the reason in the warning of the page and starts nothing', async ({ page, ready }) => {
  await page.goto(`${ready.url}/map/shop`)
  await page.locator('[data-build="shop"]').click()
  await expect(page.locator('[data-slot="map-warning"]')).toContainText('Resume refused')
  await expect(page.locator('[data-build="shop"]')).toBeEnabled()
})

test('the plan card above the columns shows building, links to the subtree and is at most four lines high; the root card shows the planning marker and a blocked Resume', async ({
  page,
  running,
}) => {
  await page.goto(`${running.url}/board`)
  const card = page.locator('[data-plan-card="plan-shop"]')
  await expect(card).toHaveAttribute('data-state', 'building')
  await expect(card.locator('[data-text="detail"]')).toHaveText('0 of 1 ticket done')
  await expect(card.locator('[data-link="subtree"]')).toHaveAttribute('href', '/map/shop')
  expect((await card.boundingBox())?.height ?? 999).toBeLessThanOrEqual(112)
  const plansTop = (await page.locator('[data-board="plans"]').boundingBox())?.y ?? 0
  const columnsTop = (await page.locator('[data-board="columns"]').boundingBox())?.y ?? 0
  expect(plansTop).toBeLessThan(columnsTop)
  await expect(page.locator('[data-ticket="shop/01"] [data-link="plan"]')).toHaveAttribute('href', '/board#plan-shop')
  await shoot(page, 'plan card building')

  await page.goto(`${running.url}/map/shop`)
  await expect(page.locator('[data-marker="planning"]')).toHaveAttribute('href', '/board#plan-shop')
  await expect(page.locator('[data-build="shop"]')).toHaveText('Resume')
  await expect(page.locator('[data-build="shop"]')).toBeDisabled()
  await expect(page.locator('[data-link="blocking-plan"]')).toHaveAttribute('href', '/board#plan-shop')
})

test('a plan whose process is gone with no end shows its card as stopped', async ({ page, gone }) => {
  await page.goto(`${gone.url}/board`)
  const card = page.locator('[data-plan-card="plan-shop"]')
  await expect(card).toHaveAttribute('data-state', 'stopped')
  await expect(card.locator('[data-text="reason"]')).toContainText('its process is gone and wrote no end')
  await expect(card.locator('[data-action="stop"]')).toHaveCount(0)
})

test('the stop asks first; Keep running changes nothing, and Stop ends the process, returns the ticket to ready and shows the card stopped', async ({
  page,
  running,
}) => {
  await page.goto(`${running.url}/board`)
  const card = page.locator('[data-plan-card="plan-shop"]')
  await card.locator('[data-action="stop"]').click()
  await expect(card.locator('[data-confirm="stop"]')).toContainText('Stop shop?')
  await expect(card.locator('[data-confirm="stop"]')).toContainText('the tickets stay on the board')
  await card.locator('[data-action="keep-running"]').click()
  await expect(card.locator('[data-confirm="stop"]')).toHaveCount(0)
  await expect(card).toHaveAttribute('data-state', 'building')
  expect(() => process.kill(WORKER, 0)).not.toThrow()

  await card.locator('[data-action="stop"]').click()
  await card.locator('[data-action="confirm-stop"]').click()
  await expect(card).toHaveAttribute('data-state', 'stopped')
  await expect(card.locator('[data-text="reason"]')).toContainText('stopped by a person')
  await expect(page.locator('[data-column-cards="ready"] [data-ticket="shop/01"]')).toBeVisible()
  await expect(card.locator('[data-action="stop"]')).toHaveCount(0)
  await expect
    .poll(() => {
      try {
        process.kill(WORKER, 0)
        return 'alive'
      } catch {
        return 'gone'
      }
    })
    .toBe('gone')
  await shoot(page, 'plan card stopped')
})

test('a click on the plan card opens its drawer with the log, the tickets and the end, and a reload of its address opens it again', async ({
  page,
  gone,
}) => {
  await page.goto(`${gone.url}/board`)
  await page.locator('[data-plan-card="plan-shop"] [data-text="detail"]').click()
  const drawer = page.locator('[data-plan-drawer="plan-shop"]')
  await expect(drawer).toBeVisible()
  await expect(page).toHaveURL(`${gone.url}/board#plan-shop`)
  await expect(drawer.locator('[data-log="plan"]')).toContainText('started on commit abc')
  await expect(drawer.locator('[data-plan-ticket="shop/01"]')).toBeVisible()
  await expect(drawer.locator('[data-text="end"]')).toContainText('stopped')
  await page.reload()
  await expect(page.locator('[data-plan-drawer="plan-shop"]')).toBeVisible()
  await shoot(page, 'plan drawer open')
})
