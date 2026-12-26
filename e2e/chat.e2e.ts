// One real chat turn in a real browser: the composer POSTs to `werk serve`, the server spawns
// the fake `claude` that serve-fixture.ts put first on PATH (src/test/fake-claude.ts, mode ok),
// and the reply comes back over the SSE stream into the chat pane. This is the loop
// #how-test-browser names — server, stream and child process — that map.e2e.ts and
// board.e2e.ts cut off by aborting /api/chat. Assertions are on structure only; the PNG is
// evidence, never a verdict — #how-test-browser.
import { expect, test, type Page } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

const EVIDENCE = join(import.meta.dirname, 'evidence')
mkdirSync(EVIDENCE, { recursive: true })
const evidence = (page: Page, name: string) => page.screenshot({ path: join(EVIDENCE, `${name}.png`), fullPage: true })

test.beforeEach(async ({ page }) => {
  // No view loads a library from esm.sh. Kept offline, so a run never depends on it.
  await page.route('https://esm.sh/**', (route) => route.abort())
  await page.addInitScript(() => localStorage.clear())
})

test('a sent message runs one turn through the fake claude child and the reply lands in the pane', async ({ page }) => {
  // Sent from the home on purpose: a turn pins `main` to the place it was sent from, and the
  // page then opens there on load. Any card would move `/` for the specs after this.
  await page.goto('/')
  await expect(page.locator('#sections .home-top h2').first()).toHaveText('Fixture map')

  // The server is shared by every spec file and keeps its conversation, so count from here.
  const log = page.locator('#chat-logs .chat-log:not([hidden])')
  const you = log.locator('.msg.you')
  const agent = log.locator('.msg.agent')
  const youBefore = await you.count()
  const agentBefore = await agent.count()

  const text = `ping from the e2e chat spec ${Date.now()}`
  const posted = page.waitForResponse((r) => r.url().endsWith('/api/chat') && r.request().method() === 'POST')
  await page.locator('#chat-input').fill(text)
  await page.locator('#chat-input').press('Enter')
  expect((await posted).ok(), 'POST /api/chat was refused').toBe(true)

  // One message from you, one from the agent. The fake answers `echo <last line>` — a reply
  // only the child process on PATH can produce.
  await expect(you).toHaveCount(youBefore + 1)
  await expect(you.last()).toContainText(text)
  await expect(agent).toHaveCount(agentBefore + 1, { timeout: 15_000 })
  await expect(agent.last()).toContainText(`echo ${text}`)
  await expect(log.locator('.msg.failed')).toHaveCount(0)
  await expect(page.locator('#dead-bar')).toBeHidden()
  // The composer is free for the next turn.
  await expect(page.locator('#chat-input')).toHaveValue('')

  // The server's own record agrees with the pane: the turn is finished and both messages are in it.
  const history = await (await page.request.get('/api/chat/history')).json()
  expect(history.busy).toBe(false)
  const said = history.messages.filter((m: { from: string }) => m.from === 'you' || m.from === 'agent')
  expect(said.at(-2)).toMatchObject({ from: 'you' })
  expect(said.at(-2).text).toContain(text)
  expect(said.at(-1)).toMatchObject({ from: 'agent', text: `echo ${text}` })

  await evidence(page, 'chat-turn')
})

test('each reply a Next line offers is a button, a click is recorded, and Measure counts it (#chat-next-button)', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('#sections .home-top h2').first()).toHaveText('Fixture map')
  const log = page.locator('#chat-logs .chat-log:not([hidden])')
  const agent = log.locator('.msg.agent')
  const agentBefore = await agent.count()

  // The fake answers `echo <last line>`, so the reply's last line is this Next line.
  const marker = `offer ${Date.now()}`
  await page.locator('#chat-input').fill(`${marker}. Next: reply "go, 1" or "go, 2".`)
  await page.locator('#chat-input').press('Enter')
  await expect(agent).toHaveCount(agentBefore + 1, { timeout: 15_000 })

  // One button per offered reply, in the order written (#chat-next-shapes).
  const buttons = agent.last().locator('.next-btns .next-btn')
  await expect(buttons).toHaveText(['go, 1', 'go, 2'])

  // A click sends the reply as the person's message, and every button of the offer goes.
  await buttons.nth(1).click()
  await expect(log.locator('.msg.you').last()).toContainText('go, 2')
  await expect(agent).toHaveCount(agentBefore + 2, { timeout: 15_000 })
  await expect(log.locator('.next-btns')).toHaveCount(0)

  // #chat-next-clicks: the chat log says a button sent the reply, and the composer the offer.
  const history = await (await page.request.get('/api/chat/history')).json()
  const yours = history.messages.filter((m: { from: string }) => m.from === 'you')
  expect(yours.at(-1)).toMatchObject({ text: 'go, 2', via: 'button' })
  expect(yours.at(-2)).toMatchObject({ via: 'typed' })

  // #ui-measure-next-answers: the offer is counted as answered with a click, and the list
  // behind that legend item shows the agent's line.
  await page.locator('[data-view="measure"]').first().click()
  const panel = page.locator('#ms-next')
  await expect(panel.getByRole('heading')).toContainText('How does the person answer a next-action offer?')
  await panel.locator('[data-drill="next|*|click"]').click()
  await expect(panel.locator('.ms-drill tbody tr').filter({ hasText: marker })).toHaveCount(1)
  await evidence(page, 'chat-next-answers')
})

test('a turn that ends while the person reads higher up leaves the log where it is (#chat-scroll)', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('#sections .home-top h2').first()).toHaveText('Fixture map')
  const log = page.locator('#chat-logs .chat-log:not([hidden])')
  const agent = log.locator('.msg.agent')
  const agentBefore = await agent.count()

  // Hold the history reload that a finished turn starts, so the person can scroll first.
  let release!: () => void
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route('**/api/chat/history*', async (route) => {
    await held
    await route.continue()
  })

  // A tall message, so the log overflows its box and there is a place higher up to read.
  const tall = Array.from({ length: 80 }, (_, i) => `line ${i} of a long message`).join('\n')
  await page.locator('#chat-input').fill(tall)
  await page.locator('#chat-input').press('Enter')
  await expect(agent).toHaveCount(agentBefore + 1, { timeout: 15_000 })

  const top = await log.evaluate((el) => {
    el.scrollTop = 40
    return el.scrollTop
  })
  expect(top).toBe(40)
  release()
  // The reload rebuilds the log; the position stays.
  await expect(log.locator('.msg.you').last()).toContainText('line 79 of a long message')
  await page.waitForTimeout(300)
  expect(await log.evaluate((el) => el.scrollTop)).toBe(40)
})

// ---------- the states of the chat pane (#how-ui-states) ----------
// These specs use the conversation `main` and send from the home, as the spec above does: a
// fork would add a conversation to the server that every later spec counts. The fake claude
// takes a marker in the message ([fake:tool], [fake:ask], [fake:question], [fake:dead]) to reach
// the state under test, and every spec ends with the conversation at rest.

async function openChat(page: Page) {
  await page.goto('/')
  await expect(page.locator('#sections .home-top h2').first()).toHaveText('Fixture map')
  return page.locator('#chat-logs .chat-log:not([hidden])')
}

test('a refused message goes back to the composer, and a toast gives the reason (#chat-pane-refused)', async ({ page }) => {
  const log = await openChat(page)
  const input = page.locator('#chat-input')
  const toast = page.locator('#chat-toast')
  const sent = await log.locator('.msg.you').count()

  // The server is not reachable: the request fails before any answer.
  await page.route('**/api/chat', (route) => route.abort())
  await input.fill('Retry the build')
  await input.press('Enter')
  await expect(toast).toBeVisible()
  await expect(toast).toContainText('Message not sent: server not reachable')
  await expect(input).toHaveValue('Retry the build')
  await expect(log.locator('.msg.you')).toHaveCount(sent)
  await evidence(page, 'chat-refused')
  // The toast fades by itself.
  await expect(toast).toBeHidden({ timeout: 10_000 })

  // The server answers with an error: its reason is the toast's reason, and the text is back.
  await page.unroute('**/api/chat')
  await page.route('**/api/chat', (route) => route.fulfill({ status: 400, json: { ok: false, error: 'a message needs text or an image' } }))
  await input.press('Enter')
  await expect(toast).toContainText('Message not sent: a message needs text or an image')
  await expect(input).toHaveValue('Retry the build')
  await expect(log.locator('.msg.you')).toHaveCount(sent)
  await expect(page.locator('#dead-line')).toBeHidden()
})

test('an empty conversation offers starter messages that fill the composer and never send (#chat-pane-empty)', async ({ page }) => {
  // The server holds no empty conversation to open, so the history of `main` is served empty
  // for the first load only.
  await page.route('**/api/chat/history*', (route) =>
    route.fulfill({ json: { messages: [], busy: false, status: { state: 'idle' }, model: null, context: null, background: [] } }),
  )
  const log = await openChat(page)
  const posts: string[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('/api/chat') && r.method() === 'POST') posts.push(r.postData() ?? '')
  })

  const starters = log.locator('.chat-empty .starter')
  await expect(log.locator('.chat-empty h3')).toBeVisible()
  await expect(starters).toHaveText(['Explain this card', 'Find gaps under this card', 'Propose the next decision'])

  await starters.first().click()
  await expect(page.locator('#chat-input')).toHaveValue('Explain this card')
  await page.waitForTimeout(300)
  expect(posts, 'a click on a starter sent a message').toEqual([])
  await expect(starters).toHaveCount(3)
  await evidence(page, 'chat-empty')

  // Sending the text is the person's act. The buttons go once the conversation has a message.
  await page.unroute('**/api/chat/history*')
  await page.locator('#chat-input').press('Enter')
  await expect(log.locator('.msg.you').last()).toContainText('Explain this card')
  await expect(log.locator('.chat-empty')).toHaveCount(0)
  await expect(page.locator('#chat-state')).toHaveText('', { timeout: 15_000 })
})

test('a running tool call is a row with a timer, and the header says what runs (#chat-pane-running)', async ({ page }) => {
  const log = await openChat(page)
  await page.locator('#chat-input').fill('[fake:tool] run a call')
  await page.locator('#chat-input').press('Enter')

  // While the call runs: the header row, and the run's line with the call and a timer that counts.
  const state = page.locator('#chat-state')
  await expect(state).toContainText(/running Bash · \d+s · 2\.1k tokens/)
  const group = log.locator('.tool-group').last()
  await expect(group.locator('summary .sum-text')).toHaveText('Bash werk stale · 1 call')
  await expect(group.locator('summary .sum-time')).toHaveText(/^ · \d+s$/)
  const first = await group.locator('summary .sum-time').textContent()
  await expect(group.locator('summary .sum-time')).not.toHaveText(first!)
  await evidence(page, 'chat-running')

  // The call ends: the header returns to rest, and the opened run shows the call's time.
  await expect(state).toHaveText('', { timeout: 15_000 })
  await group.locator('summary').click()
  await expect(group.locator('.tool-call .tool-time')).toHaveText(/^ · [3-4]s$/)
  await expect(group.locator('.tool-call > .txt')).toHaveText('Bash werk stale')
  await expect(group.locator('.tool-call .tool-out')).toContainText('nothing is stale')
})

test('a turn that waits turns the question and the turn state amber (#chat-pane-waiting)', async ({ page }) => {
  await openChat(page)
  await page.locator('#chat-input').fill('[fake:ask] run a call')
  await page.locator('#chat-input').press('Enter')

  const state = page.locator('#chat-state')
  const ask = page.locator('#asks .ask').first()
  await expect(ask).toBeVisible()
  await expect(state).toContainText(/^waits for you · \d+s$/)
  await expect(state.locator('.pulse.wait')).toHaveCount(1)
  // Amber (--open) on the left border of the bar and on the dot; the dot does not pulse.
  const amber = await page.evaluate(() => {
    const probe = document.createElement('i')
    probe.style.color = 'var(--open)'
    document.body.append(probe)
    const colour = getComputedStyle(probe).color
    probe.remove()
    return colour
  })
  expect(await ask.evaluate((e) => getComputedStyle(e).borderLeftColor)).toBe(amber)
  expect(await ask.evaluate((e) => parseFloat(getComputedStyle(e).borderLeftWidth))).toBeGreaterThanOrEqual(3)
  expect(await state.locator('.pulse').evaluate((e) => [getComputedStyle(e).backgroundColor, getComputedStyle(e).animationName])).toEqual([
    amber,
    'none',
  ])
  await evidence(page, 'chat-waiting')

  // The last open question is answered: the bar goes, and the turn goes on and ends.
  await page.getByRole('button', { name: 'Allow once' }).click()
  await expect(page.locator('#asks')).toBeHidden()
  await expect(state).toHaveText('', { timeout: 15_000 })

  // A question form has the same amber border.
  await page.locator('#chat-input').fill('[fake:question] which rule?')
  await page.locator('#chat-input').press('Enter')
  const form = page.locator('#asks .ask.qa').first()
  await expect(form).toBeVisible()
  expect(await form.evaluate((e) => getComputedStyle(e).borderLeftColor)).toBe(amber)
  await expect(state).toContainText('waits for you')
  await page.getByRole('button', { name: 'Decline' }).click()
  await expect(page.locator('#asks')).toBeHidden()
  await expect(state).toHaveText('', { timeout: 15_000 })
})

test('a dead conversation shows one red line, a Copy error button and a restart hint (#chat-pane-dead)', async ({ context, page }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const log = await openChat(page)
  const input = page.locator('#chat-input')
  const hint = await input.getAttribute('placeholder')
  const results = await log.locator('.msg.result').count()

  await input.fill('[fake:dead] start')
  await input.press('Enter')

  // One red line with the first line of the error. No error bubble and no disclosure of it in the log.
  const line = page.locator('#dead-line')
  await expect(line).toBeVisible()
  await expect(page.locator('#dead-text')).toHaveText('The agent stopped: Invalid API key')
  await expect(line.getByRole('button', { name: 'Copy error' })).toBeVisible()
  await expect(input).toHaveAttribute('placeholder', 'Your next message starts a new agent')
  await expect(log.locator('.msg.result')).toHaveCount(results)
  await expect(log.locator('.msg.system').filter({ hasText: 'The agent stopped' })).toHaveCount(0)
  await expect(log.locator('.msg.system').filter({ hasText: 'Invalid API key' })).toHaveCount(0)
  await evidence(page, 'chat-dead')

  // The button copies the whole error output, not only the line.
  await line.getByRole('button', { name: 'Copy error' }).click()
  const copied = await page.evaluate(() => navigator.clipboard.readText())
  expect(copied.trim()).toBe('Invalid API key\n  at the fake agent (line 2)\n  at the fake agent (line 3)')

  // The next message starts a new agent, and the line and the hint go.
  await input.fill('hello again')
  await input.press('Enter')
  await expect(line).toBeHidden()
  await expect(input).toHaveAttribute('placeholder', hint!)
  await expect(log.locator('.msg.agent').last()).toContainText('echo hello again', { timeout: 15_000 })
})
