// #chat-tabs-clear and #chat-title: a clear parks the conversation whole and opens an empty one,
// and a conversation is titled once, after its first turn. Against the fake claude.
import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { Agent } from './agent.ts'
import { ConvoManager } from './convo-manager.ts'
import { convoTitle, describeConvoDisk } from './convos.ts'
import { paths } from './project.ts'
import { fakeEnv, scratchDir, waitFor } from './test/harness.ts'

const WERK = dirname(process.env.WERK_LOG!)
let manager: ConvoManager
let undo: () => void
let asked: string[]

beforeEach(() => {
  rmSync(paths.convos, { recursive: true, force: true })
  for (const f of ['session', 'chat.jsonl', 'settings.json']) rmSync(join(WERK, f), { force: true })
  undo = fakeEnv({ FAKE_CLAUDE_LOG: join(scratchDir(), 'fake.jsonl'), FAKE_CLAUDE_MODE: 'ok' })
  asked = []
  manager = new ConvoManager(scratchDir(), ['Read'], false, {
    titler: async (prompt) => {
      asked.push(prompt)
      return 'build stalls at plan'
    },
  })
})

afterEach(() => {
  manager.stopAll()
  undo()
})

async function turn(agent: Agent, text: string) {
  let done = false
  const off = agent.onMessage((m) => {
    if (m.done) done = true
  })
  agent.send(text)
  await waitFor(() => done, `the turn in ${agent.name}`)
  off()
}

describe('a clear in a tab', () => {
  test('parks the old conversation whole and opens an empty one on the same home card', async () => {
    const main = manager.main()
    const tab = manager.fork(main.name, 'v0')
    await turn(tab, 'why does it stall?')
    const session = tab.sessionId
    expect(session).not.toBeNull()

    const out = manager.clear(tab.name)

    expect(out.old).toBe(tab.name)
    expect(out.name).not.toBe(tab.name)
    expect(manager.isParked(tab.name)).toBe(true)
    // The old conversation keeps its session and its chat log.
    expect(tab.sessionId).toBe(session)
    expect(describeConvoDisk(tab.name)?.sessionId).toBe(session)
    expect(tab.history().some((m) => m.text === 'why does it stall?')).toBe(true)
    // The new one has the same home card, no session and none of the old history.
    const fresh = manager.ensure(out.name)
    expect(fresh.home).toBe('v0')
    expect(fresh.sessionId).toBeNull()
    expect(fresh.history().some((m) => m.text === 'why does it stall?')).toBe(false)
  })

  test('gives the new conversation the model settings of the old one', async () => {
    const tab = manager.fork(manager.main().name, 'v0')
    tab.setModel('claude-opus-5-6[1m]', null, 'high')
    const out = manager.clear(tab.name)
    expect(manager.ensure(out.name).modelSetting()).toEqual(tab.modelSetting())
  })

  test('is refused while a turn is open', async () => {
    const tab = manager.fork(manager.main().name, 'v0')
    tab.send('stay busy')
    await waitFor(() => tab.busy, 'the turn to open')
    expect(() => manager.clear(tab.name)).toThrow('wait for the current turn')
  })

  test('moves the main conversation to a name of its own and starts main empty', async () => {
    const main = manager.main()
    await turn(main, 'first question')
    const session = main.sessionId

    const out = manager.clear('main')

    expect(out.name).toBe('main')
    expect(out.old).not.toBe('main')
    const archived = describeConvoDisk(out.old)
    expect(archived?.sessionId).toBe(session)
    expect(readFileSync(archived!.chatPath, 'utf8')).toContain('first question')
    expect(manager.isParked(out.old)).toBe(true)
    // `main` has nothing left on disk but the notice that it started empty.
    expect(existsSync(join(WERK, 'session'))).toBe(false)
    expect(manager.main().sessionId).toBeNull()
    expect(
      manager
        .main()
        .history()
        .some((m) => m.text === 'first question'),
    ).toBe(false)
  })
})

describe('a conversation title', () => {
  test('is made once, after the first turn, from the first message and the reply', async () => {
    const tab = manager.fork(manager.main().name, 'v0')
    await turn(tab, 'why does it stall?')
    await waitFor(() => tab.hasTitle(), 'the title')
    expect(asked[0]).toContain('why does it stall?')
    await turn(tab, 'and the second one?')
    expect(asked).toHaveLength(1)
    expect(convoTitle(describeConvoDisk(tab.name)!)).toBe('build stalls at plan')
  })

  test("a person's title beats the generated one and is kept", async () => {
    const tab = manager.fork(manager.main().name, 'v0')
    await turn(tab, 'why does it stall?')
    await waitFor(() => tab.hasTitle(), 'the title')
    manager.rename(tab.name, 'plan stall')
    expect(convoTitle(describeConvoDisk(tab.name)!)).toBe('plan stall')
    // An empty rename gives the generated title back.
    manager.rename(tab.name, '')
    expect(convoTitle(describeConvoDisk(tab.name)!)).toBe('build stalls at plan')
  })

  test('a failed call leaves the conversation untitled and tries again, twice at most', async () => {
    manager.stopAll()
    let calls = 0
    manager = new ConvoManager(scratchDir(), ['Read'], false, {
      titler: async () => {
        calls++
        return null
      },
    })
    const tab = manager.fork(manager.main().name, 'v0')
    await turn(tab, 'one')
    await waitFor(() => calls === 1, 'the first call')
    await turn(tab, 'two')
    await waitFor(() => calls === 2, 'the second call')
    await turn(tab, 'three')
    expect(calls).toBe(2)
    expect(tab.hasTitle()).toBe(false)
  })
})
