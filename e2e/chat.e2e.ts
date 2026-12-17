import type { Step } from '@werk/fake-agent'
import type { Page } from '@playwright/test'
import { expect, shoot, test } from './support/fixture.ts'
import { init, result, resultWithWindows, text, tool, usage, wait } from './support/replies.ts'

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

const tasks = (ids: string[]): Step => ({ event: { type: 'system', subtype: 'background_tasks', tasks: ids.map((id) => ({ id })) } })

test('a late crash shows the red line with the first line of the error, and Copy error puts the whole error on the clipboard', async ({
  page,
  chatWerk,
}) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  chatWerk.play(
    [init, ...text('a1', 'half a reply'), wait(200), { stderr: 'Invalid API key' }, { stderr: 'second line of the error' }, { crash: 3 }],
    [init, ...text('b1', 'back again'), result()],
  )
  await page.goto(`${chatWerk.url}/map/checkout-retry`)
  await send(page, 'hello')

  const line = page.locator('[data-dead-line]')
  await expect(line).toContainText('The agent stopped:')
  await expect(line).not.toContainText('second line of the error')
  await expect(page.locator('[data-slot="chat-header"] [data-dead]')).toBeVisible()
  await expect(composer(page)).toHaveAttribute('placeholder', 'Your next message starts a new agent')
  await shoot(page, 'chat dead agent')

  await line.getByRole('button', { name: 'Copy error' }).click()
  const copied = await page.evaluate(() => navigator.clipboard.readText())
  expect(copied).toContain('Invalid API key')
  expect(copied).toContain('second line of the error')

  // The next message starts a new agent, and the line, the mark and the placeholder go.
  await send(page, 'again')
  await expect(page.locator('[data-dead-line]')).toHaveCount(0)
  await expect(page.locator('[data-dead]')).toHaveCount(0)
  await expect(composer(page)).toHaveAttribute('placeholder', 'Message the agent')
})

test('an ask shows an amber bar and waits for you, and Allow once removes the bar and the dot pulses again', async ({ page, chatWerk }) => {
  chatWerk.play([
    init,
    { ask: { id: 'q1', tool: 'Bash', input: { command: 'werk add retry' }, reason: 'Not on the allow list' } },
    { await: 'q1' },
    wait(2500),
    ...text('m1', 'done'),
    result(),
  ])
  await page.goto(`${chatWerk.url}/map/checkout-retry`)
  await send(page, 'run it')

  const bar = page.locator('[data-ask="q1"]')
  await expect(bar).toContainText('werk add retry')
  await expect(bar).toContainText('Not on the allow list')
  await expect(bar).toHaveClass(/border-l-status-open/)
  await expect(page.locator('[data-turn-text]')).toContainText('waits for you')
  await expect(page.locator('[data-turn-state]')).toHaveAttribute('data-turn-state', 'waiting')
  await expect(page.locator('.animate-pulse[data-pulse]')).toHaveCount(0)
  await shoot(page, 'chat ask waits for you')

  await bar.getByRole('button', { name: 'Allow once' }).click()
  await expect(page.locator('[data-ask]')).toHaveCount(0)
  await expect(page.locator('[data-turn-state]')).toHaveAttribute('data-turn-state', 'running')
  await expect(page.locator('.animate-pulse[data-pulse]')).toHaveCount(1)
})

test('Escape denies the open question from anywhere', async ({ page, chatWerk }) => {
  chatWerk.play([init, { ask: { id: 'q1', tool: 'Bash', input: { command: 'rm x' } } }, { await: 'q1' }, ...text('m1', 'refused'), result()])
  await page.goto(`${chatWerk.url}/map/checkout-retry`)
  await send(page, 'run it')
  await expect(page.locator('[data-ask="q1"]')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-ask]')).toHaveCount(0)
  await expect(page.locator('[data-turn-end]')).toBeVisible()
})

test('a question form answered with one pick and free text sends the answer and shows no error', async ({ page, chatWerk }) => {
  const questions = [
    { question: 'Which store?', header: 'Store', multiSelect: false, options: [{ label: 'File', description: 'One file' }, { label: 'Db' }] },
  ]
  chatWerk.play([init, { ask: { id: 'q1', tool: 'AskUserQuestion', input: { questions } } }, { await: 'q1' }, ...text('m1', 'thanks'), result()])
  await page.goto(`${chatWerk.url}/map/checkout-retry`)
  await send(page, 'ask me')

  const form = page.locator('[data-ask="q1"]')
  await expect(form.locator('[data-option]').first()).toContainText('A File — One file')
  await expect(form.getByRole('button', { name: 'Submit answer' })).toBeDisabled()
  await form.locator('[data-option]').first().click()
  await form.getByPlaceholder('Something else').fill('and a log')
  await shoot(page, 'chat question form')
  await form.getByRole('button', { name: 'Submit answer' }).click()

  await expect(page.locator('[data-ask]')).toHaveCount(0)
  await expect(page.locator('[data-turn-end]')).toHaveAttribute('data-ok', 'true')
  await expect(page.locator('[data-toast]')).toHaveCount(0)
  await expect(page.locator('[data-dead-line]')).toHaveCount(0)
})

test('a list of two background tasks pins a line under the log until a list of zero arrives', async ({ page, chatWerk }) => {
  chatWerk.play([init, ...text('m1', 'started two'), tasks(['a', 'b']), result(), wait(2500), tasks([])])
  await page.goto(`${chatWerk.url}/map/checkout-retry`)
  await send(page, 'start work')

  const pinned = page.locator('[data-slot="status-lines"] [data-background-line]')
  await expect(pinned).toContainText('Background work runs')
  await expect(page.locator('[data-turn-end]')).toBeVisible()
  await expect(page.locator('[data-turn-state]')).toHaveAttribute('data-turn-state', 'running')
  await shoot(page, 'chat background tasks')
  await expect(pinned).toHaveCount(0)
  await expect(page.locator('[data-turn-state]')).toHaveAttribute('data-turn-state', 'idle')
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

const pick = async (page: Page, control: string, option: string) => {
  await page.getByRole('button', { name: control }).click()
  await page.getByRole('option', { name: option, exact: true }).click()
}

test('the header picks the model and the effort, a switch resets the effort, and a reload shows the saved choice', async ({ page, chatWerk }) => {
  chatWerk.play([init, ...text('m1', 'hi'), result()])
  await page.goto(`${chatWerk.url}/map/checkout-retry`)
  await expect(page.getByRole('button', { name: 'Model' })).toContainText('Sonnet')
  await expect(page.getByRole('button', { name: 'Effort' })).toContainText('high')
  await pick(page, 'Effort', 'max')
  await expect(page.getByRole('button', { name: 'Effort' })).toContainText('max')
  await pick(page, 'Model', 'Opus')
  await expect(page.getByRole('button', { name: 'Model' })).toContainText('Opus')
  await expect(page.getByRole('button', { name: 'Effort' })).toContainText('medium')
  await shoot(page, 'chat model and effort')
  await page.reload()
  await expect(page.getByRole('button', { name: 'Model' })).toContainText('Opus')
  await expect(page.getByRole('button', { name: 'Effort' })).toContainText('medium')
})

test('the selectors are disabled while a reply runs', async ({ page, chatWerk }) => {
  chatWerk.play([init, ...text('m1', 'part one'), wait(2500), ...text('m2', 'part two'), result()])
  await page.goto(`${chatWerk.url}/map/checkout-retry`)
  await send(page, 'go')
  await expect(page.getByRole('button', { name: 'Model' })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Effort' })).toBeDisabled()
  await expect(page.locator('[data-turn-end]')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Model' })).toBeEnabled()
})

test('the pie shows the fill of the latest call, and Clear context empties the chat, also after a reload', async ({ page, chatWerk }) => {
  chatWerk.play([
    init,
    usage('m1', 100_000),
    ...text('m2', 'an old answer'),
    usage('m3', 250_000),
    resultWithWindows({ 'claude-sonnet-5-5[1m]': 1_000_000 }),
  ])
  await page.goto(`${chatWerk.url}/map/checkout-retry`)
  await expect(page.locator('[data-slot="context-pie"]')).toHaveAttribute('aria-label', 'Context 0% full')
  await send(page, 'hello')
  await expect(page.locator('[data-turn-end]')).toBeVisible()
  await expect(page.locator('[data-slot="context-pie"]')).toHaveAttribute('aria-label', 'Context 25% full')
  await expect(page.locator('[data-slot="context-pie"]')).toHaveAttribute('data-band', 'blue')
  await page.reload()
  await expect(page.locator('[data-slot="context-pie"]')).toHaveAttribute('aria-label', 'Context 25% full')
  await expect(page.locator('[data-turn]')).toHaveCount(1)

  await page.locator('[data-slot="context-pie"]').click()
  await expect(page.locator('[data-slot="context-percent"]')).toHaveText('25%')
  await shoot(page, 'chat context popover')
  await page.getByRole('button', { name: 'Clear context' }).click()
  await expect(page.locator('[data-turn]')).toHaveCount(0)
  await expect(page.locator('[data-state="empty"]')).toBeVisible()
  await expect(page.locator('[data-slot="context-pie"]')).toHaveAttribute('aria-label', 'Context 0% full')
  await page.reload()
  await expect(page.locator('[data-state="empty"]')).toBeVisible()
  await expect(page.locator('[data-turn]')).toHaveCount(0)
})
