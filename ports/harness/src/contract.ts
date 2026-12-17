import { afterEach, describe, expect, test } from 'bun:test'
import type { Runner } from '@werk/runner-port'
import type { Harness, HarnessEvent, HarnessSession } from './index.ts'

/** What a scripted agent does, in terms every adapter's agent can play. */
export type ContractStep =
  | { text: string }
  | { tool: { id: string; name: string; input: Record<string, unknown>; result: string; error?: boolean } }
  | { ask: { id: string; tool: string; input: Record<string, unknown> } }
  | { end: { costUsd: number } }
  /** The agent dies at once, with no end of turn. */
  | { crash: number }

export interface HarnessFixture {
  harness: Harness
  runner: Runner
  cwd: string
  /** Makes the next sessions of a role play these replies, one reply per message. */
  play(role: string, replies: ContractStep[][]): Promise<void>
  cleanup(): Promise<void> | void
}

async function collectTurn(session: HarnessSession, turns = 1): Promise<HarnessEvent[]> {
  const seen: HarnessEvent[] = []
  let ended = 0
  for await (const event of session.events()) {
    seen.push(event)
    if (event.type === 'end' && ++ended >= turns) break
  }
  return seen
}

const without = (events: HarnessEvent[], type: HarnessEvent['type']) => events.filter((e) => e.type !== type)

/** Every harness adapter must pass this suite (see the harness port card). */
export function runHarnessContract(name: string, make: () => Promise<HarnessFixture> | HarnessFixture): void {
  describe(`harness contract: ${name}`, () => {
    const open: HarnessFixture[] = []
    const sessions: HarnessSession[] = []
    const fresh = async () => {
      const fixture = await make()
      open.push(fixture)
      return fixture
    }
    const start = async (fixture: HarnessFixture, role: string, prompt = 'go') => {
      const session = await fixture.harness.start({ role, cwd: fixture.cwd, prompt }, fixture.runner)
      sessions.push(session)
      return session
    }
    afterEach(async () => {
      for (const session of sessions.splice(0)) await session.stop()
      for (const fixture of open.splice(0)) await fixture.cleanup()
    })

    test('the adapter declares each optional capability as true or false', async () => {
      const { harness } = await fresh()
      for (const key of ['resume', 'permissionAsks', 'partialMessages', 'cost'] as const) expect(typeof harness.capabilities[key]).toBe('boolean')
      expect(harness.name.length).toBeGreaterThan(0)
    })

    test('a reply of text ends the turn with success', async () => {
      const fixture = await fresh()
      await fixture.play('builder', [[{ text: 'hello' }, { end: { costUsd: 0 } }]])
      const events = without(await collectTurn(await start(fixture, 'builder')), 'session')
      expect(events.map((e) => e.type)).toEqual(['text', 'end'])
      expect(events[0]).toEqual({ type: 'text', text: 'hello' })
      expect(events[1]).toMatchObject({ type: 'end', ok: true })
    })

    test('a tool call is followed by its result with the same id', async () => {
      const fixture = await fresh()
      await fixture.play('builder', [[{ tool: { id: 't1', name: 'Bash', input: { command: 'ls' }, result: 'a.txt' } }, { end: { costUsd: 0 } }]])
      const events = without(await collectTurn(await start(fixture, 'builder')), 'session')
      expect(events.map((e) => e.type)).toEqual(['tool_call', 'tool_result', 'end'])
      expect(events[0]).toEqual({ type: 'tool_call', id: 't1', name: 'Bash', input: { command: 'ls' } })
      expect(events[1]).toEqual({ type: 'tool_result', id: 't1', text: 'a.txt', error: false })
    })

    test('a failed tool result is marked as an error', async () => {
      const fixture = await fresh()
      await fixture.play('builder', [[{ tool: { id: 't1', name: 'Bash', input: {}, result: 'boom', error: true } }, { end: { costUsd: 0 } }]])
      const events = await collectTurn(await start(fixture, 'builder'))
      expect(events.find((e) => e.type === 'tool_result')).toMatchObject({ id: 't1', error: true })
    })

    test('the end of a turn carries the cost when the adapter declares cost', async () => {
      const fixture = await fresh()
      await fixture.play('builder', [[{ end: { costUsd: 0.25 } }]])
      const end = (await collectTurn(await start(fixture, 'builder'))).find((e) => e.type === 'end')
      expect(end).toMatchObject({ type: 'end', ok: true, costUsd: fixture.harness.capabilities.cost ? 0.25 : null })
    })

    test('an agent that dies before it ends its turn gives an end with ok false', async () => {
      const fixture = await fresh()
      await fixture.play('builder', [[{ text: 'partial' }, { crash: 9 }]])
      const events = without(await collectTurn(await start(fixture, 'builder')), 'session')
      expect(events.map((e) => e.type)).toEqual(['text', 'end'])
      expect(events[1]).toMatchObject({ type: 'end', ok: false })
      expect((events[1] as { error?: string }).error).toBeTruthy()
    })

    test('a chat session answers each message it is sent with the next reply', async () => {
      const fixture = await fresh()
      await fixture.play('chat', [
        [{ text: 'one' }, { end: { costUsd: 0 } }],
        [{ text: 'two' }, { end: { costUsd: 0 } }],
      ])
      const session = await start(fixture, 'chat', 'first message')
      const iterator = session.events()[Symbol.asyncIterator]()
      const turn = async () => {
        const seen: HarnessEvent[] = []
        for (let next = await iterator.next(); !next.done; next = await iterator.next()) {
          seen.push(next.value)
          if (next.value.type === 'end') break
        }
        return without(seen, 'session')
      }
      expect((await turn()).map((e) => e.type === 'text' && e.text)).toEqual(['one', false])
      session.send('second message')
      expect((await turn()).map((e) => e.type === 'text' && e.text)).toEqual(['two', false])
    })

    test('a stop ends the event stream, also when the agent waits for a next message', async () => {
      const fixture = await fresh()
      await fixture.play('chat', [[{ text: 'one' }, { end: { costUsd: 0 } }]])
      const session = await start(fixture, 'chat')
      await collectTurn(session)
      await session.stop()
      const drained = (async () => {
        for await (const _ of session.events()) {
          // Nothing more is expected after a stop.
        }
        return 'finished'
      })()
      const outcome = await Promise.race([drained, Bun.sleep(5000).then(() => 'still open')])
      expect(outcome).toBe('finished')
    })

    test('a permission ask reaches the stream and a denial comes back as an error result with the ask id', async () => {
      const fixture = await fresh()
      if (!fixture.harness.capabilities.permissionAsks) return
      await fixture.play('builder', [[{ ask: { id: 'q1', tool: 'Bash', input: { command: 'rm x' } } }]])
      const session = await start(fixture, 'builder')
      const seen: HarnessEvent[] = []
      for await (const event of session.events()) {
        seen.push(event)
        if (event.type === 'ask') session.answer(event.id, false)
        if (event.type === 'tool_result') break
      }
      expect(seen.find((e) => e.type === 'ask')).toEqual({ type: 'ask', id: 'q1', tool: 'Bash', input: { command: 'rm x' } })
      expect(seen.at(-1)).toMatchObject({ type: 'tool_result', id: 'q1', error: true })
    })
  })
}
