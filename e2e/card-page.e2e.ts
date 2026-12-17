import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { accepted, added, AT, expect, shoot, startWerk, test as base, type Werk, writeProject } from './support/fixture.ts'

const REPO = join(import.meta.dirname, '..')
const event = (type: string, fields: Record<string, unknown>) => ({ type, at: AT, actor: 'fixture', ...fields })
/** A real decided card with the facts that the decide check asks for, and a depends_on link to each card of `deps`. */
const decided = (id: string, title: string, deps: string[] = []) => [
  added(id, title, 'what', { why: `${title} decides one thing.` }),
  ...deps.map((to) => event('map:linked', { from: id, to, link: 'depends_on', why: `${id} takes ${to}` })),
  event('map:edited', { id, who: 'me' }),
  event('map:kill-added', { id, form: 'revisit' }),
  event('map:status-set', { id, status: 'decided' }),
  accepted(id),
]

/** A map with a parent card, two real sub-cards, a proposed one, an option, and a decided card that went stale. */
function writeShop(dir: string) {
  writeProject(dir, [
    event('map:root-added', { id: 'what', title: 'The shop', why: 'It sells.' }),
    event('map:root-added', { id: 'how', title: 'How', why: 'Small steps.' }),
    added('parent-card', 'Parent `card` of the shop', 'what', { why: 'Why **parent**, see #how.', body: 'The body of the parent.', who: 'you' }),
    accepted('parent-card'),
    added('kid-one', 'Kid one', 'parent-card', { why: 'A [link](https://example.com) in a tile.' }),
    accepted('kid-one'),
    added('kid-two', 'Kid two', 'parent-card', { status: 'proto' }),
    accepted('kid-two'),
    added('kid-ghost', 'A proposed kid', 'parent-card'),
    added('parent-card:opt0', 'Another way', 'parent-card', { kind: 'option', parent: null, whyNot: 'It lost.' }),
    accepted('parent-card:opt0'),
    event('map:linked', { from: 'parent-card:opt0', to: 'parent-card', link: 'alternative_to', why: '' }),
    ...decided('base', 'Base decision'),
    ...decided('user', 'A card that uses the base', ['base']),
    event('map:reopened', { id: 'base', reason: 'invalidated', why: 'It was wrong.' }),
    event('map:noted', { id: 'user', text: 'Check this after the base is decided again.' }),
  ])
}

let running: { werk: Werk; stop: () => Promise<void>; halt: () => Promise<void> }
const test = base.extend<{ shop: Werk }>({
  // biome-ignore lint/correctness/noEmptyPattern: Playwright reads the fixtures that a function needs from its first parameter, which must be an object pattern.
  shop: async ({}, use) => use(running.werk),
})
test.describe.configure({ mode: 'serial' })
test.beforeAll(async () => {
  running = await startWerk(writeShop)
})
test.afterAll(async () => {
  await running.stop()
})

const cli = (dir: string, ...args: string[]) =>
  execFileSync('bun', [join(REPO, 'core', 'program', 'src', 'cli.ts'), ...args], { cwd: dir, env: process.env, encoding: 'utf8' })

/** Marks the window so a page load, which drops the mark, shows. */
const markWindow = (page: Page) => page.evaluate(() => Object.assign(window, { noReload: true }))
const stillLoaded = (page: Page) => page.evaluate(() => (window as { noReload?: boolean }).noReload === true)

test('a reload of a card address opens the same card, and an option id is a valid address', async ({ page, shop }) => {
  await page.goto(`${shop.url}/map/parent-card`)
  await expect(page.locator('[data-hero="parent-card"] h2')).toContainText('Parent card of the shop')
  await expect(page.locator('[data-hero="parent-card"] h2 code')).toHaveText('card')
  await page.reload()
  await expect(page.locator('[data-hero="parent-card"]')).toBeVisible()
  await page.goto(`${shop.url}/map/${encodeURIComponent('parent-card:opt0')}`)
  await expect(page.locator('[data-hero="parent-card:opt0"]')).toBeVisible()
  await expect(page.locator('[data-hero] [data-tag="kind"]')).toHaveText('option')
})

test('the hero shows the id, kind, status and who label as tags, and the full text', async ({ page, shop }) => {
  await page.goto(`${shop.url}/map/parent-card`)
  const tags = page.locator('[data-hero="parent-card"] [data-row="tags"]')
  await expect(tags).toContainText('parent-card')
  await expect(tags.locator('[data-tag="kind"]')).toHaveText('card')
  await expect(tags.locator('[data-tag="status"]')).toContainText('open')
  await expect(tags.locator('[data-tag="who"]')).toHaveText('you decide')
  await expect(page.locator('[data-hero] [data-text="why"] strong')).toHaveText('parent')
  await expect(page.locator('[data-hero] [data-text="why"] a.ref')).toHaveAttribute('href', '/map/how')
  await expect(page.locator('[data-hero] [data-text="body"]')).toContainText('The body of the parent.')
  await shoot(page, 'card page of a parent')
})

test('a stale card spells stale in its tag row and is tinted red', async ({ page, shop }) => {
  await page.goto(`${shop.url}/map/user`)
  await expect(page.locator('[data-hero="user"] [data-tag="stale"]')).toHaveText('stale')
  await expect(page.locator('[data-hero="user"] [data-tag="status"]')).toContainText('decided')
  await shoot(page, 'card page of a stale card')
})

test('a card page lists its kill row, its neighbours with the link reason, the trace of its mark and its note, in that order', async ({
  page,
  shop,
}) => {
  await page.goto(`${shop.url}/map/user`)
  const kill = page.locator('[data-section="kills"] [data-kill="1"]')
  await expect(kill).toContainText('revisit at any time')
  await expect(kill.locator('button')).toHaveCount(0)
  const row = page.locator('[data-links="depends_on"] [data-link-row="base"]')
  await expect(row).toContainText('Base decision')
  await expect(row).toContainText('user takes base')
  const trace = page.locator('[data-trace="stale"]')
  await expect(trace).toContainText('STALE from #base, invalidated')
  await expect(trace).toContainText('It was wrong.')
  await expect(trace).toContainText('user -> base: user takes base')
  await expect(page.locator('[data-section="notes"]')).toContainText('Check this after the base is decided again.')
  const order = await page
    .locator('[data-hero], [data-section], [data-links]')
    .evaluateAll((all) =>
      all.map((el) => (el as HTMLElement).dataset.hero ?? (el as HTMLElement).dataset.section ?? (el as HTMLElement).dataset.links),
    )
  expect(order.indexOf('kills')).toBeLessThan(order.indexOf('depends_on'))
  expect(order.at(-1)).toBe('notes')
  await shoot(page, 'card page with kill rows, links, trace and notes')
})

test('the proposed sub-card shows as a tile after the real tiles, and the options use the same tile', async ({ page, shop }) => {
  await page.goto(`${shop.url}/map/parent-card`)
  const tiles = page.locator('[data-section="subcards"] [data-tile]')
  await expect(tiles).toHaveCount(3)
  expect(await tiles.evaluateAll((all) => all.map((tile) => (tile as HTMLElement).dataset.tile))).toEqual(['kid-one', 'kid-two', 'kid-ghost'])
  await expect(tiles.nth(2)).toHaveAttribute('data-ghost', '')
  await expect(tiles.nth(2).locator('[data-tag="proposed"]')).toHaveText('proposed')
  await expect(page.locator('[data-section="subcards"] h2')).toContainText('1 proposed')
  // The tile is one link: its why line shows a link as its text.
  await expect(tiles.first().locator('a')).toHaveCount(0)
  await expect(tiles.first()).toContainText('A link in a tile.')
  await expect(page.locator('[data-section="options"] [data-tile="parent-card:opt0"]')).toContainText('It lost.')
  await shoot(page, 'card page sub-card tiles')
})

test('a click on a tile opens its card with no page load, and Back returns with no page load', async ({ page, shop }) => {
  await page.goto(`${shop.url}/map/parent-card`)
  await markWindow(page)
  await page.locator('[data-tile="kid-one"]').click()
  await expect(page.locator('[data-hero="kid-one"]')).toBeVisible()
  expect(page.url()).toBe(`${shop.url}/map/kid-one`)
  await expect(page.getByRole('navigation', { name: 'Breadcrumbs' }).locator('[aria-current="page"]').first()).toHaveText('Kid one')
  await page.goBack()
  await expect(page.locator('[data-hero="parent-card"]')).toBeVisible()
  expect(page.url()).toBe(`${shop.url}/map/parent-card`)
  await page.goForward()
  await expect(page.locator('[data-hero="kid-one"]')).toBeVisible()
  expect(await stillLoaded(page)).toBe(true)
})

test('a click with a modifier key is left to the browser', async ({ page, shop }) => {
  await page.goto(`${shop.url}/map/parent-card`)
  const [opened] = await Promise.all([
    page.context().waitForEvent('page'),
    page.locator('[data-tile="kid-two"]').click({ modifiers: ['ControlOrMeta'] }),
  ])
  await opened.waitForLoadState()
  expect(opened.url()).toBe(`${shop.url}/map/kid-two`)
  expect(page.url()).toBe(`${shop.url}/map/parent-card`)
})

test('a card added from the command line makes an open page redraw with the new tile', async ({ page, shop }) => {
  await page.goto(`${shop.url}/map/parent-card`)
  await markWindow(page)
  await expect(page.locator('[data-section="subcards"] [data-tile]')).toHaveCount(3)
  cli(shop.dir, 'add', 'kid-cli', '--title', 'Added from the command line', '--parent', 'parent-card')
  await expect(page.locator('[data-tile="kid-cli"]')).toBeVisible()
  await expect(page.locator('[data-section="subcards"] [data-tile]')).toHaveCount(4)
  expect(await stillLoaded(page)).toBe(true)
})

test('the id in the hero copies itself on a click', async ({ page, shop, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto(`${shop.url}/map/kid-two`)
  await page.locator('[data-copy-id]').click()
  await expect(page.locator('[data-copy-id]')).toHaveAttribute('data-copied', '')
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('kid-two')
})

test('after a server restart the page reads the card again and shows a write made while the server was down', async ({ page, shop }) => {
  const port = Number(new URL(shop.url).port)
  await page.goto(`${shop.url}/map/parent-card`)
  await markWindow(page)
  await expect(page.locator('[data-tile="kid-late"]')).toHaveCount(0)
  await running.halt()
  appendFileSync(join(shop.dir, '.werk', 'log.jsonl'), `${JSON.stringify(added('kid-late', 'Written while the server was down', 'parent-card'))}\n`)
  const again = await startWerk(writeShop, { dir: shop.dir, port })
  try {
    await expect(page.locator('[data-tile="kid-late"]')).toBeVisible({ timeout: 20_000 })
    expect(await stillLoaded(page)).toBe(true)
  } finally {
    await again.halt()
  }
})
