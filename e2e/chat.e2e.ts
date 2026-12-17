import type { Page } from '@playwright/test'
import { expect, shoot, test } from './support/fixture.ts'
import { init, result, text, tool, wait } from './support/replies.ts'

const composer = (page: Page) => page.getByRole('textbox', { name: 'Message' })
const headerText = (page: Page) => page.locator('[data-turn-text]')

async function send(page: Page, message: string) {
  await composer(page).fill(message)
  await composer(page).press('Enter')
}

test('an empty chat offers starters, and a starter fills the composer and sends nothing', async ({ page, chatWerk }) => {
  chatWerk.play([init, ...text('m1', 'unused'), result()])
  await page.goto(`${chatWerk.url}/map/checkout-retry`)
  await expect(page.locator('[data-state="empty"]')).toBeVisible()
  await shoot(page, 'chat empty')
  await page.getByRole('button', { name: 'Explain this card' }).click()
  await expect(composer(page)).toHaveValue('Explain this card')
  await expect(page.locator('[data-turn]')).toHaveCount(0)
  await expect(page.locator('[data-state="empty"]')).toBeVisible()
})

test('a message streams its reply under it, the header row shows state, seconds and tokens, and the turn ends with duration and cost', async ({
  page,
  chatWerk,
}) => {
  chatWerk.play([init, ...text('m1', 'Three tries, as asked.', 1500), result(0.25, 2000)])
  await page.goto(`${chatWerk.url}/map/checkout-retry`)
  await send(page, 'Make it **three** tries')

  const turn = page.locator('[data-turn]').first()
  await expect(turn.locator('[data-role="message"] strong')).toHaveText('three')
  await expect(headerText(page)).toHaveText(/^writing · \d+s · 7 tokens$/)
  await expect(turn.locator('[data-part="streaming"]')).toContainText('Three tries')
  await shoot(page, 'chat running')

  await expect(turn.locator('[data-part="text"]')).toHaveText('Three tries, as asked.')
  await expect(turn.locator('[data-turn-end]')).toHaveText('2s · $0.25')
  await expect(headerText(page)).toHaveText('2s · $0.25')
})

test('a second message sent during a reply waits, and the late part of the first reply lands above it', async ({ page, chatWerk }) => {
  chatWerk.play([init, ...text('a1', 'part one'), wait(1500), ...text('a2', 'part two'), result()], [...text('b1', 'for the second'), result()])
  await page.goto(`${chatWerk.url}/map/checkout-retry`)
  await send(page, 'first')
  await expect(page.locator('[data-turn]').first()).toContainText('part one')
  await send(page, 'second')

  const second = page.locator('[data-turn]').nth(1)
  await expect(second.locator('[data-waiting]')).toHaveText('○ waits for the reply above')
  await expect(page.locator('[data-turn]').first()).toContainText('part two')
  await expect(second).not.toContainText('part two')
  await expect(second).toContainText('for the second')
  await expect(page.locator('[data-waiting]')).toHaveCount(0)
})

test('three tool calls collapse into one closed line that names the latest call, and the call in progress counts its seconds', async ({
  page,
  chatWerk,
}) => {
  chatWerk.play([
    init,
    ...tool('t1', 'Read', { file_path: 'src/a.ts' }, 'file text'),
    ...tool('t2', 'Glob', { pattern: '*.ts' }, 'a.ts'),
    ...tool('t3', 'Bash', { command: 'werk show retry' }),
    wait(3500),
    ...text('m9', 'all done'),
    result(),
  ])
  await page.goto(`${chatWerk.url}/map/checkout-retry`)
  await send(page, 'look around')

  const run = page.locator('[data-run]')
  await expect(run).toHaveCount(1)
  await expect(run.locator('[data-run-line]')).toHaveText('Bash werk show retry')
  await expect(run).toContainText('3 calls')
  await expect(run).not.toHaveAttribute('open', '')
  await expect(run.locator('[data-timer]')).toHaveText(/^· [0-9]s$/)
  await expect(run.locator('[data-timer]')).toHaveText(/^· [1-9]s$/)
  await expect(page.locator('[data-turn-text]')).toContainText('running a tool')

  await run.locator('summary').click()
  await expect(run.locator('[data-call]')).toHaveCount(3)
  await expect(run).toContainText('src/a.ts')
  await expect(page.locator('[data-turn-end]')).toBeVisible()
})

test('the dot becomes a stop icon under the pointer, and a click interrupts the running turn', async ({ page, chatWerk }) => {
  chatWerk.play([init, ...text('m1', 'working on it'), wait(30_000), ...text('m2', 'never'), result()])
  await page.goto(`${chatWerk.url}/map/checkout-retry`)
  await send(page, 'take your time')
  const stop = page.getByRole('button', { name: 'Stop the turn' })
  await expect(stop).toBeVisible()
  await expect(stop).toHaveAttribute('data-icon', 'dot')
  await stop.hover()
  await expect(stop).toHaveAttribute('data-icon', 'stop')
  await stop.click()
  await expect(page.locator('[data-turn-end]')).toContainText('the turn was interrupted')
  await expect(stop).toHaveCount(0)
  await expect(page.locator('[data-turn]')).toHaveCount(1)
  await expect(page.locator('[data-turn]')).not.toContainText('never')
})

test('with the server down, a send puts the text back in the composer and shows a toast', async ({ page, chatWerk }) => {
  chatWerk.play([init, ...text('m1', 'unused'), result()])
  await page.goto(`${chatWerk.url}/map/checkout-retry`)
  await expect(page.locator('[data-state="empty"]')).toBeVisible()
  await chatWerk.stop()
  await send(page, 'Retry the build')

  await expect(page.locator('[data-toast]')).toHaveText(/Message not sent: server not reachable/)
  await expect(composer(page)).toHaveValue('Retry the build')
  await expect(page.locator('[data-turn]')).toHaveCount(0)
  await shoot(page, 'chat refused')
  // The toast fades by itself.
  await expect(page.locator('[data-toast]')).toHaveCount(0, { timeout: 8000 })
})

test('a reload keeps the conversation and opens it at the newest message', async ({ page, chatWerk }) => {
  chatWerk.play([init, ...text('m1', 'one'), result()], [...text('m2', 'two'), result()])
  await page.goto(`${chatWerk.url}/map/checkout-retry`)
  await send(page, 'first message')
  await expect(page.locator('[data-turn-end]')).toHaveCount(1)
  await page.reload()
  await expect(page.locator('[data-turn]')).toHaveCount(1)
  await expect(page.locator('[data-turn]')).toContainText('first message')
  await expect(page.locator('[data-turn]')).toContainText('one')
})

test('a reply offered in the Next line is a button that sends it, keeps the draft, and goes with the next message', async ({ page, chatWerk }) => {
  chatWerk.play([init, ...text('m1', 'Done.\nNext: reply "go, 1" or "go, 2".'), result()], [...text('m2', 'ok'), result()])
  await page.goto(`${chatWerk.url}/map/checkout-retry`)
  await send(page, 'start')
  const buttons = page.locator('[data-next-reply]')
  await expect(buttons).toHaveText(['go, 1', 'go, 2'])
  await shoot(page, 'chat next buttons')

  await composer(page).fill('my draft')
  await buttons.first().click()
  await expect(page.locator('[data-turn]').nth(1).locator('[data-role="message"]')).toHaveText('go, 1')
  await expect(composer(page)).toHaveValue('my draft')
  await expect(buttons).toHaveCount(0)
})
