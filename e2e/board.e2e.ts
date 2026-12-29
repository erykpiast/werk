// The ticket board in a real browser, against `werk serve` on the fixture board.jsonl. See
// #ui-board, #ui-board-columns, #ui-board-control. The specs run in order on one server,
// so the ones that write to the board (reorder, archive) come last.
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

const EVIDENCE = join(import.meta.dirname, 'evidence')
mkdirSync(EVIDENCE, { recursive: true })
const evidence = (page: Page, name: string) => page.screenshot({ path: join(EVIDENCE, `${name}.png`), fullPage: true })

test.beforeEach(async ({ page }) => {
  await page.route('**/api/chat', (route) => route.abort())
  await page.route('https://esm.sh/**', (route) => route.abort())
  await page.addInitScript(() => localStorage.clear())
  await page.goto('/')
  await page.locator('#view-toggle').getByRole('button', { name: 'Board' }).click()
})

const column = (page: Page, name: string) => page.locator(`.bcol[data-col="${name}"]`)
const card = (page: Page, id: string) => page.locator(`.tcard[data-ticket="${id}"]`)

test('five columns, each ticket in its own, title only plus its counts', async ({ page }) => {
  await expect(page.locator('.bcol h3')).toHaveText([/^blocked/, /^ready/, /^building/, /^merging/, /^done/])
  await expect(column(page, 'ready').locator('.tcard')).toHaveCount(3)
  await expect(column(page, 'blocked').locator('.tcard')).toHaveCount(1)
  // demo/01: three passes, so two retries; the held-out set went red after its merge.
  await expect(card(page, 'demo/01').locator('.tb-retry')).toHaveText('↻2')
  // demo/02: two passes, so one retry. One retry is not "more than once": no badge.
  await expect(card(page, 'demo/02').locator('.tb-retry')).toHaveCount(0)
  await expect(card(page, 'demo/01').locator('.tb-heldout')).toBeVisible()
  // demo/02 is building with a live session: it pulses. demo/05's blocker is done.
  await expect(card(page, 'demo/02').locator('.pulse')).toBeVisible()
  await expect(card(page, 'demo/01').locator('.pulse')).toHaveCount(0)
  await expect(column(page, 'ready').locator('.tc-trigger')).toHaveCount(3)
  // #ui-board: the gate sits on the plan card, and no separate run line sits above the columns.
  await expect(page.locator('.pcard[data-plan="demo"] .pc-gate')).toContainText('G2 waits for you')
  await expect(page.locator('.run-strip, .run-row')).toHaveCount(0)
  await evidence(page, 'board-columns')
})

test('a click opens the drawer: the slice left, the relations right', async ({ page }) => {
  await card(page, 'demo/01').click()
  const drawer = page.locator('#ticket-drawer')
  await expect(drawer).toBeVisible()
  await expect(drawer.locator('.td-slice')).toContainText('The board lists every ticket in its column.')
  await expect(drawer.locator('.td-side')).toContainText('held-out red')
  await expect(drawer.locator('.td-log')).toHaveCount(0)
  // The held-out badge links to the follow-up ticket.
  await drawer.locator('.td-side .td-tref', { hasText: 'demo/06' }).click()
  await expect(drawer.locator('.td-head h2')).toHaveText('Fix the held-out step')
  await expect(drawer.locator('.td-side')).toContainText('Follow-up of')
})

test('an open ticket has its own address, Back closes it, and a missing ticket says so (#ui-board-address)', async ({ page }) => {
  const drawer = page.locator('#ticket-drawer')
  await card(page, 'demo/01').click()
  await expect(drawer.locator('.td-head h2')).toBeVisible()
  await expect(page).toHaveURL(/\/board\/demo\/01$/)
  await page.reload()
  await expect(drawer.locator('.td-slice')).toContainText('The board lists every ticket in its column.')
  await page.goBack()
  await expect(page).toHaveURL(/\/board$/)
  await expect(drawer.locator('.td-head')).toHaveCount(0)
  await page.goto(page.url() + '/demo/99')
  await expect(page.locator('#board-msg')).toContainText('Ticket demo/99 is not on the board.')
  await expect(page).toHaveURL(/\/board$/)
  await evidence(page, 'board-ticket-address')
})

test('the full view: the rail on the left, the status line and the build on the right', async ({ page }) => {
  await card(page, 'demo/01').click()
  const drawer = page.locator('#ticket-drawer')
  await expect(drawer.locator('.tv-rail .mini')).toBeVisible()
  await expect(drawer.locator('.banner')).toContainText('Done')
  // The fixture has no pipeline log: the build section says so instead of drawing boxes.
  await expect(drawer.locator('.tv-build')).toContainText('not recorded')
  // The rail folds to a toggle, and the choice outlives a redraw.
  await drawer.locator('[data-side-toggle]').click()
  await expect(drawer).toHaveClass(/side-off/)
  await evidence(page, 'board-ticket-view')
})

test('a building ticket shows its live log above the slice', async ({ page }) => {
  await card(page, 'demo/02').click()
  const log = page.locator('#ticket-drawer .td-log')
  await expect(log).toContainText('Reading the ticket.')
  await expect(log).toContainText('▸ Bash make test')
  await evidence(page, 'board-drawer-live')
})

test('a build that refused its ticket sent it back to ready, and the drawer says why', async ({ page }) => {
  await expect(column(page, 'ready').locator('.tcard[data-ticket="demo/03"]')).toBeVisible()
  await card(page, 'demo/03').click()
  await expect(page.locator('#ticket-drawer .banner')).toContainText('the build refused: werk: no ticket file at')
})

test('a cited card opens on the map', async ({ page }) => {
  await card(page, 'demo/02').click()
  await page.locator('#ticket-drawer .td-side a.ref', { hasText: '#upstream' }).click()
  await expect(page.locator('#map-view')).toBeVisible()
  await expect(page.locator('#hero h1')).toHaveText('Upstream decision')
})

test('an open ticket shows the cards its builds proposed, or that they proposed none (#ui-board-drawer)', async ({ page }) => {
  // The server is shared, so the obligations are added to the board the page reads, and the
  // cards that answer them to the graph (#build-card-obligation).
  const obligations: Record<string, object[]> = {
    'demo/01': [
      { id: 'build-a', at: '2026-10-01T10:00:00.000Z', cites: [] },
      { id: 'build-b', at: '2026-10-01T11:00:00.000Z', cites: [] },
    ],
    'demo/02': [{ id: 'build-c', at: '2026-10-01T12:00:00.000Z', cites: [], followed: ['upstream'] }],
    'demo/03': [{ id: 'build-d', at: '2026-10-01T13:00:00.000Z', cites: [] }],
  }
  await page.route('**/api/board', async (route) => {
    const res = await route.fetch()
    const data = await res.json()
    for (const t of data.tickets) t.obligations = obligations[t.id] ?? []
    await route.fulfill({ response: res, json: data })
  })
  await page.route('**/api/graph', async (route) => {
    const res = await route.fetch()
    const data = await res.json()
    data.nodes.push({ id: 'built', kind: 'card', title: 'A card a build proposed', status: 'open', proposed: true })
    data.answers = { 'build-a': ['built'], 'build-b': ['sibling'] }
    await route.fulfill({ response: res, json: data })
  })
  await page.reload()
  const decisions = page.locator('#ticket-drawer .td-sec').filter({ has: page.locator('h4', { hasText: 'Decisions' }) })
  await card(page, 'demo/01').click()
  await expect(decisions.locator('li')).toHaveText(['#built proposal', '#sibling accepted'])
  await card(page, 'demo/02').click()
  await expect(decisions).toContainText('No new card. Followed #upstream.')
  await card(page, 'demo/03').click()
  await expect(decisions.locator('p')).toHaveText('No new card.')
  // No build of demo/04 started: no section. And no card in the map shows an obligation.
  await card(page, 'demo/04').click()
  await expect(page.locator('#ticket-drawer .td-head h2')).toBeVisible()
  await expect(decisions).toHaveCount(0)
  await page.goto('/map/sibling')
  await expect(page.locator('#alarms')).not.toContainText('obligation')
  await expect(page.locator('#alarms')).not.toContainText('owes the map')
})

test('the plan drawer has a Held-out tab: a dot per step, and the open step shows its output and screenshot (#ui-board-plan-heldout)', async ({
  page,
}) => {
  await page.locator('.pcard[data-plan="demo"]').click()
  const drawer = page.locator('#ticket-drawer')
  await expect(drawer.locator('[data-ptab]')).toHaveText(['Log', 'Spec', 'Tickets 6', 'Decisions', /^Held-out/])
  // The tickets moved from the rail into their tab.
  await expect(drawer.locator('.td-side')).not.toContainText('demo/03')
  await drawer.locator('[data-ptab="tickets"]').click()
  await expect(drawer.locator('.ptab-tickets li')).toHaveCount(6)
  // Each ticket shows the passes and the cost of its builds, so the digest's Merged list is not repeated.
  await expect(drawer.locator('.ptab-tickets li', { hasText: 'demo/01' })).toContainText('3 passes, $')
  await expect(drawer.locator('.td-side')).not.toContainText('3 passes, $1.00')
  // The digest shows each part once: the run's summary in the rail, the cards for G2 in the
  // Decisions tab, and not what the Decisions and Held-out tabs list in full.
  const rail = drawer.locator('.td-side')
  await expect(rail).toContainText('Cost $5.31')
  await expect(rail).toContainText('passes: 3, red 2')
  await expect(rail).not.toContainText('a builder choice')
  await expect(rail).not.toContainText('Send is disabled')
  await expect(rail).not.toContainText('A proposed rule')
  await drawer.locator('[data-ptab="decisions"]').click()
  await expect(drawer.locator('.td-g2cards')).toContainText('A proposed rule')
  // The G2 control stays above the tabs, on every tab.
  await drawer.locator('[data-ptab="heldout"]').click()
  await expect(drawer.locator('.td-approve')).toBeVisible()
  const pane = drawer.locator('.ptab-pane.ho')
  await expect(pane.locator('.ho-head')).toContainText('1 red · 1 passed · 0 not run · 2 of 3 ended · 1 running')
  await expect(drawer.locator('[data-ptab="heldout"]')).toContainText('1×')
  await expect(pane.locator('.ho-tile')).toHaveCount(2)
  await expect(pane.locator('.ho-tile[data-ho-ticket="demo/02"] .ho-dot.running')).toHaveCount(1)
  // The tile with a red step opens first, on its red step.
  await expect(pane.locator('.ho-row.on')).toContainText('01.2')
  await expect(pane.locator('.ho-out')).toContainText('Received: enabled')
  await expect(pane.locator('.ho-shots img')).toHaveJSProperty('naturalWidth', 1)
  await evidence(page, 'plan-heldout')
  await pane.locator('[data-ho-step="01.1"]').click()
  await expect(pane.locator('.ho-out')).toContainText('1 pass')
  await pane.locator('[data-ho-ticket="demo/02"]').click()
  await expect(pane.locator('.ho-out')).toContainText('The test has not ended.')
  // The tab is remembered: the drawer opens on it again.
  await card(page, 'demo/01').click()
  await page.locator('.pcard[data-plan="demo"]').click()
  await expect(drawer.locator('.ptab.on')).toContainText('Held-out')
})

test('no archive on a done ticket; archive asks for a reason, refuses an empty one, and says nothing is deleted', async ({ page }) => {
  await card(page, 'demo/01').click()
  await expect(page.locator('#ticket-drawer [data-archive]')).toHaveCount(0)
  await card(page, 'demo/04').click()
  // #ui-board-control: the first answer is empty and is asked again; the second has a reason.
  const messages: string[] = []
  const answers = ['  ', 'the spec dropped it']
  page.on('dialog', (d) => {
    messages.push(d.message())
    void d.accept(answers.shift())
  })
  await page.locator('#ticket-drawer [data-archive]').click()
  await expect(card(page, 'demo/04')).toHaveCount(0)
  expect(messages).toHaveLength(2)
  expect(messages[0]).toContain('never deleted')
  expect(messages[0]).toContain('werk ticket restore demo/04')
  expect(messages[1]).toContain('needs a reason that is not empty')
})

test('dragging a ready ticket to the top reorders ready', async ({ page }) => {
  const ready = column(page, 'ready').locator('.tcard')
  await expect(ready).toHaveCount(2)
  const before = await ready.evaluateAll((els) => els.map((e) => e.getAttribute('data-ticket')))
  const last = before[before.length - 1]!
  await card(page, last).dragTo(ready.first(), { targetPosition: { x: 10, y: 2 } })
  await expect(ready.first()).toHaveAttribute('data-ticket', last)
})

test('a building ticket does not drag back to ready; archiving it ends the build (#ui-board-control)', async ({ page }) => {
  await expect(card(page, 'demo/02').locator('.pulse')).toBeVisible()
  await expect(card(page, 'demo/02')).not.toHaveAttribute('draggable', 'true')
  await card(page, 'demo/02').click()
  let message = ''
  page.once('dialog', (d) => {
    message = d.message()
    void d.accept('stop this build')
  })
  await page.locator('#ticket-drawer [data-archive]').click()
  expect(message).toContain('This ends its build. The build branch stays.')
  await expect(card(page, 'demo/02')).toHaveCount(0)
  await expect(column(page, 'ready').locator('.tcard[data-ticket="demo/02"]')).toHaveCount(0)
})
