import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { AT, expect, shoot, startWerk, test as base, type Werk, writeFixtureProject } from './support/fixture.ts'

const event = (type: string, fields: Record<string, unknown>) => ({ type, at: AT, actor: 'fixture', ...fields })
const planned = (id: string, title: string, blockedBy: string[] = []) => event('board:planned', { id, title, blockedBy })
const building = (id: string) => event('board:moved', { id, to: 'building', maker: 'trigger', reason: '' })
const session = (id: string, pid: number) => event('board:session-started', { id, session: `s-${id}`, pid, log: `transcripts/s-${id}.jsonl` })
/** A run whose loop is this test's own process, which lives while the test runs. */
const run = (subtree: string) => event('board:run-started', { run: `run-${subtree}`, subtree, pid: process.pid, commit: 'abc' })
/** A process that no machine holds: a builder that died. */
const DEAD = 999_999_999

const TICKET = `title: Ready one
cites: checkout-retry
blocked_by:
stories: 1
touches: board view

## What to build

Show the board under the header.

## Acceptance criteria

- [ ] The board shows five columns.

## Checks

- \`make test\`
`

/** A fixture project with a board log, and the ticket file of w/01. */
const withBoard = (events: Record<string, unknown>[]) => (dir: string) => {
  writeFixtureProject(dir)
  writeFileSync(join(dir, '.werk', 'board.jsonl'), `${events.map((e) => JSON.stringify(e)).join('\n')}\n`)
  const tickets = join(dir, '.werk', 'plan', 'w', 'tickets')
  mkdirSync(tickets, { recursive: true })
  writeFileSync(join(tickets, '01-ready-one.md'), TICKET)
}

const LONG = 'A ticket whose title is much too long for two lines of a card that is only two hundred pixels wide, so it is cut with an ellipsis'

const reading = [
  planned('w/01', 'Ready one'),
  planned('w/02', 'Ready two'),
  planned('w/03', 'Blocked by the first', ['w/01']),
  planned('w/04', 'Builds right now'),
  planned('w/05', 'Builder died'),
  planned('w/06', LONG),
  building('w/04'),
  session('w/04', process.pid),
  building('w/05'),
  session('w/05', DEAD),
  run('w'),
]
const editing = [
  planned('w/01', 'First'),
  planned('w/02', 'Second'),
  planned('w/03', 'Third'),
  planned('w/04', 'Fourth'),
  planned('w/05', 'Fifth'),
  run('w'),
]
const quiet = [planned('w/01', 'First'), planned('w/02', 'Second')]

let a: Awaited<ReturnType<typeof startWerk>>
let b: Awaited<ReturnType<typeof startWerk>>
let c: Awaited<ReturnType<typeof startWerk>>
const test = base.extend<{ reading: Werk; editing: Werk; quiet: Werk }>({
  // biome-ignore lint/correctness/noEmptyPattern: Playwright reads the fixtures that a function needs from its first parameter, which must be an object pattern.
  reading: async ({}, use) => use(a.werk),
  // biome-ignore lint/correctness/noEmptyPattern: Playwright reads the fixtures that a function needs from its first parameter, which must be an object pattern.
  editing: async ({}, use) => use(b.werk),
  // biome-ignore lint/correctness/noEmptyPattern: Playwright reads the fixtures that a function needs from its first parameter, which must be an object pattern.
  quiet: async ({}, use) => use(c.werk),
})
test.beforeAll(async () => {
  ;[a, b, c] = await Promise.all([startWerk(withBoard(reading)), startWerk(withBoard(editing)), startWerk(withBoard(quiet))])
})
test.afterAll(async () => {
  await Promise.all([a.stop(), b.stop(), c.stop()])
})

const ids = (page: import('@playwright/test').Page, column: string) =>
  page.locator(`[data-column-cards="${column}"] [data-ticket]`).evaluateAll((cards) => cards.map((card) => (card as HTMLElement).dataset.ticket))

test('the Board tab opens /board, which shows five columns with the placed tickets, each column at least 200 pixels wide', async ({
  page,
  reading,
}) => {
  await page.goto(`${reading.url}/map`)
  await expect(page.getByRole('tab')).toHaveCount(2)
  await page.getByRole('tab', { name: 'Board' }).click()
  await expect(page).toHaveURL(`${reading.url}/board`)
  await expect(page.getByRole('tab', { name: 'Board' })).toHaveAttribute('aria-selected', 'true')
  for (const column of ['blocked', 'ready', 'building', 'merging', 'done']) {
    await expect(page.locator(`[data-column-box="${column}"]`)).toBeVisible()
    expect((await page.locator(`[data-column-box="${column}"]`).boundingBox())?.width).toBeGreaterThanOrEqual(200)
  }
  expect(await ids(page, 'ready')).toEqual(['w/01', 'w/02', 'w/06'])
  expect(await ids(page, 'blocked')).toEqual(['w/03'])
  expect(await ids(page, 'building')).toEqual(['w/04', 'w/05'])
  await shoot(page, 'board five columns')
})

test('a ticket card shows two rows, and a long title is cut at two lines with its full text on hover', async ({ page, reading }) => {
  await page.goto(`${reading.url}/board`)
  const card = page.locator('[data-ticket="w/06"]')
  await expect(card.locator('[data-text="title"]')).toHaveAttribute('title', LONG)
  const height = (await card.boundingBox())?.height ?? 0
  expect(height).toBeLessThan(110)
  await expect(page.locator('[data-ticket="w/03"] [data-count="blocked"]')).toHaveText('⏳1')
})

test('only a building ticket whose scripted builder runs shows the live dot', async ({ page, reading }) => {
  await page.goto(`${reading.url}/board`)
  await expect(page.locator('[data-ticket="w/04"] [data-live-dot]')).toBeVisible()
  await expect(page.locator('[data-ticket="w/05"] [data-live-dot]')).toHaveCount(0)
  await expect(page.locator('[data-live-dot]')).toHaveCount(1)
})

test('a click opens the drawer under the board, a reload of its address opens it again, and Back closes it', async ({ page, reading }) => {
  await page.goto(`${reading.url}/board`)
  await page.locator('[data-ticket="w/01"] [data-text="title"]').click()
  await expect(page).toHaveURL(`${reading.url}/board/w/01`)
  const drawer = page.locator('[data-drawer="w/01"]')
  await expect(drawer).toBeVisible()
  await expect(drawer.locator('[data-text="title"]')).toHaveText('Ready one')
  await expect(drawer.locator('[data-chip-state="ready"]')).toBeVisible()
  await expect(drawer).toContainText('Show the board under the header.')
  await expect(drawer).toContainText('The board shows five columns.')
  await expect(drawer.locator('[data-rail-part="cites"] a')).toHaveAttribute('href', '/map/checkout-retry')
  await expect(drawer.locator('[data-chip="w/03"]')).toContainText('blocked')
  await shoot(page, 'board drawer open')

  await page.reload()
  await expect(page.locator('[data-drawer="w/01"]')).toBeVisible()

  await page.goBack()
  await expect(page).toHaveURL(`${reading.url}/board`)
  await expect(page.locator('[data-drawer]')).toHaveCount(0)
})

test('the rail folds to a strip and the choice survives a reload', async ({ page, reading }) => {
  await page.goto(`${reading.url}/board/w/01`)
  await page.locator('[data-action="fold-rail"]').click()
  await expect(page.locator('[data-rail="folded"]')).toBeVisible()
  await page.reload()
  await expect(page.locator('[data-rail="folded"]')).toBeVisible()
  await page.locator('[data-action="unfold-rail"]').click()
  await expect(page.locator('[data-rail="open"]')).toBeVisible()
})

test('an address that names a ticket the board does not hold opens the board with a message', async ({ page, reading }) => {
  await page.goto(`${reading.url}/board/w/42`)
  await expect(page.locator('[data-text="message"]')).toHaveText('The ticket w/42 is not there.')
  await expect(page.locator('[data-column-box="ready"]')).toBeVisible()
  await expect(page.locator('[data-drawer]')).toHaveCount(0)
})

test('the drawer of a building ticket shows the live log and the state chip with the running dot', async ({ page, reading }) => {
  await page.goto(`${reading.url}/board/w/04`)
  await expect(page.locator('[data-drawer="w/04"] [data-chip-state="building"] [data-live-dot]')).toBeVisible()
  await expect(page.locator('[data-drawer="w/04"] [data-log]')).toBeVisible()
})

test('an archive with an empty reason is refused, and with a reason the drawer shows who archived it and why', async ({ page, editing }) => {
  await page.goto(`${editing.url}/board/w/03`)
  await page.locator('[data-action="archive"]').click()
  await expect(page.locator('[data-confirm="archive"]')).toContainText('An agent can restore it.')
  await page.locator('[data-action="confirm-archive"]').click()
  await expect(page.getByRole('alert')).toHaveText('A reason is needed.')
  await expect(page.locator('[data-drawer="w/03"] [data-archived]')).toHaveCount(0)

  await page.getByLabel('Reason').fill('the spec dropped it')
  await page.locator('[data-action="confirm-archive"]').click()
  const note = page.locator('[data-drawer="w/03"] [data-archived]')
  await expect(note).toContainText('the spec dropped it')
  await expect(note).toContainText('person:')
  await expect(page.locator('[data-drawer="w/03"] [data-action="archive"]')).toHaveCount(0)
  await shoot(page, 'board drawer archived')
})

test('dragging a ready ticket onto another reorders the ready column, and the order stays after a reload', async ({ page, editing }) => {
  await page.goto(`${editing.url}/board`)
  // The archived w/03 keeps its place in the ready column.
  expect(await ids(page, 'ready')).toEqual(['w/01', 'w/02', 'w/03', 'w/04', 'w/05'])
  await page.locator('[data-ticket="w/02"]').dragTo(page.locator('[data-ticket="w/01"]'))
  await expect.poll(() => ids(page, 'ready')).toEqual(['w/02', 'w/01', 'w/03', 'w/04', 'w/05'])
  await page.reload()
  expect(await ids(page, 'ready')).toEqual(['w/02', 'w/01', 'w/03', 'w/04', 'w/05'])
})

test('inside a run, a drag into building or the trigger icon starts a ready ticket early', async ({ page, editing }) => {
  await page.goto(`${editing.url}/board`)
  await page.locator('[data-ticket="w/04"]').dragTo(page.locator('[data-column-box="building"]'))
  await expect.poll(() => ids(page, 'building')).toEqual(['w/04'])
  await page.locator('[data-trigger="w/05"]').click()
  await expect.poll(() => ids(page, 'building')).toEqual(['w/04', 'w/05'])
})

test('outside a run, a drag into building does nothing and no trigger icon shows', async ({ page, quiet }) => {
  await page.goto(`${quiet.url}/board`)
  await expect(page.locator('[data-trigger]')).toHaveCount(0)
  await page.locator('[data-ticket="w/01"]').dragTo(page.locator('[data-column-box="building"]'))
  await page.waitForTimeout(500)
  expect(await ids(page, 'building')).toEqual([])
  expect(await ids(page, 'ready')).toEqual(['w/01', 'w/02'])
})

test('a drag that is not a reorder or a trigger moves nothing', async ({ page, quiet }) => {
  await page.goto(`${quiet.url}/board`)
  await page.locator('[data-ticket="w/01"]').dragTo(page.locator('[data-column-box="done"]'))
  await page.waitForTimeout(300)
  expect(await ids(page, 'ready')).toEqual(['w/01', 'w/02'])
  expect(await ids(page, 'done')).toEqual([])
})
