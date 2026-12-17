import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Step } from '@werk/fake-agent'
import type { Page } from '@playwright/test'
import { accepted, added, AT, expect, shoot, startWerk, test, writeProject } from './support/fixture.ts'
import { init, result, text } from './support/replies.ts'

const event = (type: string, fields: Record<string, unknown>) => ({ type, at: AT, actor: 'fixture', ...fields })

const OLD = ['The first old paragraph says one thing.', 'The second old paragraph says another thing.', 'The third old paragraph says a last thing.']
const NEW = [
  'Completely different opening text now stands here.',
  'An unrelated sentence entirely follows after it.',
  'And a fresh closing remark ends the whole body.',
]

/** A map with a parent that has real children, a proposed child, two proposed cards, a rewrite of most of a body, and an amend that a decided card would not survive. */
function writeMap(dir: string) {
  writeProject(dir, [
    event('map:root-added', { id: 'what', title: 'The shop', why: 'It sells.' }),
    event('map:root-added', { id: 'how', title: 'How', why: 'Small steps.' }),
    added('parent-card', 'A parent card', 'what', { why: 'It has children.' }),
    accepted('parent-card'),
    added('kid-one', 'Kid one', 'parent-card'),
    accepted('kid-one'),
    added('kid-two', 'Kid two', 'parent-card'),
    accepted('kid-two'),
    added('lonely', 'A card with no children', 'what'),
    accepted('lonely'),
    added('ghost-x', 'Proposed X', 'parent-card'),
    added('ghost-y', 'Proposed Y', 'parent-card'),
    added('rewrite', 'A card with a rewrite', 'what', { why: 'Same reason.', body: OLD.join('\n\n') }),
    accepted('rewrite'),
    event('map:proposed', { id: 'rewrite', ops: OLD.map((old, i) => ({ tag: 'elaborated', old, new: NEW[i] })) }),
    added('refuse-me', 'A decided card', 'what', { why: 'Decided by me.' }),
    event('map:edited', { id: 'refuse-me', who: 'me' }),
    event('map:kill-added', { id: 'refuse-me', form: 'revisit' }),
    event('map:status-set', { id: 'refuse-me', status: 'decided' }),
    accepted('refuse-me'),
    event('map:proposed', { id: 'refuse-me', who: 'you' }),
  ])
}

/** A server of its own for one test, on the map above, with the fake agent playing the replies that the test writes. */
async function boot(...replies: Step[][]) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'werk-e2e-script-')))
  const scriptPath = join(base, 'script.json')
  writeFileSync(scriptPath, JSON.stringify({ roles: { chat: { replies } } }))
  const started = await startWerk(writeMap, undefined, { WERK_FAKE_SCRIPT: scriptPath })
  return {
    url: started.werk.url,
    stop: async () => {
      await started.stop()
      rmSync(base, { recursive: true, force: true })
    },
  }
}

const composer = (page: Page) => page.getByRole('textbox', { name: 'Message' })
const send = async (page: Page, message: string) => {
  await composer(page).fill(message)
  await composer(page).press('Enter')
}

test('a click on the ✓ of a proposed card makes it real, and the page shows it as a real card', async ({ page }) => {
  const werk = await boot()
  try {
    await page.goto(`${werk.url}/map/parent-card`)
    const tile = page.locator('[data-tile="ghost-x"]')
    await expect(tile).toHaveAttribute('data-ghost', '')
    await expect(tile.locator('[data-tag="proposed"]')).toBeVisible()
    await shoot(page, 'a proposed card with its accept')
    await page.locator('[data-accept="ghost-x"]').click()
    await expect(page.locator('[data-tile="ghost-x"]')).not.toHaveAttribute('data-ghost', '')
    await expect(page.locator('[data-tile="ghost-x"] [data-tag="proposed"]')).toHaveCount(0)
    await expect(page.locator('[data-accept="ghost-x"]')).toHaveCount(0)
    await expect(page.locator('[data-slot="map-warning"]')).toBeHidden()
    await page.locator('[data-tile="ghost-x"]').click()
    await expect(page.locator('[data-hero="ghost-x"]')).toBeVisible()
    await expect(page.locator('[data-hero="ghost-x"] [data-remove-open]')).toBeVisible()
  } finally {
    await werk.stop()
  }
})

test('the ✕ on a card with children offers both answers with counts, and the reparent answer keeps the children under the named parent', async ({
  page,
}) => {
  const werk = await boot()
  try {
    await page.goto(`${werk.url}/map/parent-card`)
    await page.locator('[data-hero="parent-card"] [data-remove-open]').click()
    const confirm = page.locator('[data-hero="parent-card"] [data-confirm="remove"]')
    await expect(confirm).toBeVisible()
    await expect(confirm).toContainText('has 4 children')
    await expect(confirm.locator('[data-remove-do="subtree"]')).toContainText('whole subtree (5 cards)')
    await expect(confirm.locator('[data-remove-do="reparent"]')).toContainText('move its 4 children up to #what')
    await shoot(page, 'the removal asks inside the card')
    await confirm.locator('[data-remove-cancel]').click()
    await expect(confirm).toBeHidden()
    await page.locator('[data-hero="parent-card"] [data-remove-open]').click()
    await confirm.locator('[data-remove-do="reparent"]').click()
    await expect(page.locator('main')).toContainText('Removed from the map')
    await page.goto(`${werk.url}/map/what`)
    await expect(page.locator('[data-tile="kid-one"]')).toBeVisible()
    await expect(page.locator('[data-tile="kid-two"]')).toBeVisible()
    await expect(page.locator('[data-tile="parent-card"]')).toHaveCount(0)
  } finally {
    await werk.stop()
  }
})

test('a card with no children asks one plain question, and a top card has no ✕', async ({ page }) => {
  const werk = await boot()
  try {
    await page.goto(`${werk.url}/map/lonely`)
    await page.locator('[data-remove-open]').click()
    await expect(page.locator('[data-confirm="remove"]')).toContainText('Remove #lonely?')
    await expect(page.locator('[data-remove-do="reparent"]')).toHaveCount(0)
    await page.locator('[data-remove-do="subtree"]').click()
    await expect(page.locator('main')).toContainText('Removed from the map')
    await page.goto(`${werk.url}/map/what`)
    await expect(page.locator('[data-hero="what"]')).toBeVisible()
    await expect(page.locator('[data-remove-open]')).toHaveCount(0)
  } finally {
    await werk.stop()
  }
})

test('a pending rewrite of most of the body opens on After, and the switch shows Before and Changes', async ({ page }) => {
  const werk = await boot()
  try {
    await page.goto(`${werk.url}/map/rewrite`)
    const hero = page.locator('[data-hero="rewrite"]')
    await expect(hero).toHaveAttribute('data-reading', 'after')
    await expect(hero.locator('[data-reading-panel="after"]')).toBeVisible()
    await expect(hero.locator('[data-reading-panel="after"] [data-block="after"][data-bar]')).toHaveCount(3)
    await expect(hero.locator('[data-reading-panel="after"]')).toContainText(NEW[0] as string)
    await shoot(page, 'a pending rewrite reads as After')
    await hero.locator('[data-reading-pick="changes"]').click()
    await expect(hero.locator('[data-reading-panel="changes"]')).toBeVisible()
    await expect(hero.locator('[data-reading-panel="changes"] del').first()).toBeVisible()
    await expect(hero.locator('[data-reading-panel="changes"] ins').first()).toBeVisible()
    await shoot(page, 'a pending rewrite reads as Changes')
    await hero.locator('[data-reading-pick="before"]').click()
    await expect(hero.locator('[data-reading-panel="before"]')).toContainText(OLD[0] as string)
    await expect(hero.locator('[data-reading-panel="after"]')).toBeHidden()
    // The pick holds for the card when the page is drawn again.
    await page.evaluate(() => window.dispatchEvent(new PopStateEvent('popstate')))
    await expect(hero).toHaveAttribute('data-reading', 'before')
    await hero.locator('[data-accept="rewrite"]').click()
    await expect(page.locator('[data-hero="rewrite"] [data-switch]')).toHaveCount(0)
    await expect(page.locator('[data-hero="rewrite"] [data-text="body"]')).toContainText(NEW[0] as string)
  } finally {
    await werk.stop()
  }
})

test('a refused accept appears in the chat as the message of the person, and no warning shows', async ({ page }) => {
  const werk = await boot([init, ...text('m1', 'Which kill criterion applies?'), result()])
  try {
    await page.goto(`${werk.url}/map/refuse-me`)
    await page.locator('[data-hero="refuse-me"] [data-accept]').click()
    const message = page.locator('[data-turn] [data-role="message"]').first()
    await expect(message).toContainText('#refuse-me refused')
    await expect(message).toContainText('cannot be decided')
    await expect(page.locator('[data-turn]').first()).toContainText('Which kill criterion applies?')
    await expect(page.locator('[data-slot="map-warning"]')).toBeHidden()
    await shoot(page, 'a refused accept in the chat')
  } finally {
    await werk.stop()
  }
})

test('after Next: accept #x and #y, accepting #x sends nothing and accepting #y sends the answer', async ({ page }) => {
  const werk = await boot(
    [init, ...text('m1', 'Both are ready.\nNext: accept #ghost-x and #ghost-y.'), result()],
    [...text('m2', 'Thanks, going on.'), result()],
  )
  try {
    await page.goto(`${werk.url}/map/parent-card`)
    await send(page, 'Propose two cards')
    await expect(page.locator('[data-turn]').first()).toContainText('Both are ready.')
    await expect(page.locator('[data-turn-end]')).toHaveCount(1)
    await page.locator('[data-accept="ghost-x"]').click()
    await expect(page.locator('[data-accept="ghost-x"]')).toHaveCount(0)
    await expect(page.locator('[data-turn]')).toHaveCount(1)
    // A card that no offer names sends nothing either, and #y still answers the offer.
    await page.locator('[data-accept="ghost-y"]').click()
    const answer = page.locator('[data-turn]').nth(1)
    await expect(answer.locator('[data-role="message"]')).toHaveText('accepted #ghost-x, #ghost-y')
    await expect(answer).toContainText('Thanks, going on.')
    await shoot(page, 'the map answers the next line')
  } finally {
    await werk.stop()
  }
})

test('an accept that no Next line names sends nothing to the chat', async ({ page }) => {
  const werk = await boot()
  try {
    await page.goto(`${werk.url}/map/parent-card`)
    await page.locator('[data-accept="ghost-x"]').click()
    await expect(page.locator('[data-accept="ghost-x"]')).toHaveCount(0)
    await expect(page.locator('[data-turn]')).toHaveCount(0)
  } finally {
    await werk.stop()
  }
})
