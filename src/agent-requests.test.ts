// #chat-approval, #chat-tabs-signal: what a conversation's agent and its subagents wait for,
// against a stand-in child. Every wait enters one queue with who asks, the conversation shows
// as waiting until it is answered, and the answer reaches the child that asked.
import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { EventEmitter } from 'node:events'
import { readFileSync, rmSync } from 'node:fs'
import { PassThrough } from 'node:stream'
import { dirname } from 'node:path'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import type { SpawnChild, Status } from './agent.ts'
import { ConvoManager } from './convo-manager.ts'
import { paths } from './project.ts'
import { waitFor } from './test/harness.ts'

class FakeChild extends EventEmitter {
  stdin = new PassThrough()
  stdout = new PassThrough()
  stderr = new PassThrough()
  heard: string[] = []
  constructor() {
    super()
    this.stdin.on('data', (d) => this.heard.push(String(d)))
  }
  kill() {
    setTimeout(() => this.emit('exit', null), 0)
    return true
  }
  say(event: unknown) {
    this.stdout.write(JSON.stringify(event) + '\n')
  }
  /** The control responses written to the child, parsed. */
  replies() {
    return this.heard
      .join('')
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l))
      .filter((m) => m.type === 'control_response')
      .map((m) => m.response)
  }
}

let children: Map<string, FakeChild>
let manager: ConvoManager

beforeEach(() => {
  rmSync(paths.convos, { recursive: true, force: true })
  rmSync(paths.asks, { force: true })
  children = new Map()
  const spawnChild: SpawnChild = (_cmd, _args, opts) => {
    const child = new FakeChild()
    children.set(opts.convo!, child)
    return child as unknown as ChildProcessWithoutNullStreams
  }
  manager = new ConvoManager(dirname(dirname(paths.log)), ['Read'], false, { spawnChild })
})

// Answered before the stop, so no ask of one test is logged during the next one.
afterEach(async () => {
  for (const ask of manager.asks.open()) manager.asks.answer(ask.id, 'deny')
  await Bun.sleep(0)
  manager.stopAll()
})

function start(name: 'map-manager' | 'assistant') {
  const agent = name === 'assistant' ? manager.assistant() : manager.mapManager()
  agent.send('go')
  return { agent, child: children.get(name)! }
}

const bash = (more: object = {}) => ({ subtype: 'can_use_tool', tool_name: 'Bash', input: { command: 'touch x' }, ...more })
const request = (id: string, body: object) => ({ type: 'control_request', request_id: id, request: body })
const open = (n: number) => waitFor(() => (manager.asks.open().length === n ? manager.asks.open() : null), `${n} open requests`)

describe('one queue of what agents wait for', () => {
  test('holds the requests of several conversations, each with who asks, and each answer reaches its child', async () => {
    const a = start('assistant')
    const m = start('map-manager')
    a.child.say({
      type: 'system',
      subtype: 'task_started',
      task_id: 'agent-1',
      description: '[t4] merge queue',
      task_type: 'local_agent',
    })
    a.child.say(request('r1', bash({ agent_id: 'agent-1' })))
    await open(1)
    m.child.say(request('r2', bash()))
    const [first, second] = await open(2)
    expect(first).toMatchObject({ convo: 'assistant', agent: { id: 'agent-1', name: '[t4] merge queue' } })
    expect(second).toMatchObject({ convo: 'map-manager', tool: 'Bash' })
    expect(second.agent).toBeUndefined()
    expect(second.card?.buttons.map((b) => b.answer)).toEqual(['allow', 'deny'])
    expect(Number.isNaN(Date.parse(second.at))).toBe(false)

    manager.asks.answer('r2', 'deny')
    await waitFor(() => m.child.replies().length, 'the reply')
    expect(m.child.replies()[0]).toMatchObject({ subtype: 'success', request_id: 'r2', response: { behavior: 'deny' } })
    expect(a.child.replies()).toEqual([])
    manager.asks.answer('r1', 'allow')
    await waitFor(() => a.child.replies().length, 'the reply')
    expect(a.child.replies()[0]).toMatchObject({ request_id: 'r1', response: { behavior: 'allow' } })
    // The ask log says which subagent asked.
    const logged = readFileSync(paths.asks, 'utf8')
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l))
    expect(logged.map((l) => [l.convo, l.agent])).toEqual([
      ['map-manager', undefined],
      ['assistant', '[t4] merge queue'],
    ])
  })

  test('a nested subagent is named by its own task', async () => {
    const { child } = start('assistant')
    child.say({ type: 'system', subtype: 'task_started', task_id: 'outer', description: 'outer' })
    child.say({ type: 'system', subtype: 'task_started', task_id: 'inner', description: 'inner', parent_task_id: 'outer' })
    child.say(request('r1', bash({ agent_id: 'inner' })))
    const [ask] = await open(1)
    expect(ask.agent).toEqual({ id: 'inner', name: 'inner' })
  })

  test('a conversation shows as waiting while its turn streams on, and after the turn ends', async () => {
    const { agent, child } = start('map-manager')
    const seen: Status['state'][] = []
    agent.onStatus((s) => seen.push(s.state))
    child.say({ type: 'system', subtype: 'init', session_id: 's1' })
    child.say(request('r1', bash()))
    await open(1)
    // The same turn goes on: another call starts, and tokens arrive. The mark must hold.
    child.say({ type: 'stream_event', event: { type: 'message_start', message: { id: 'm1' } } })
    child.say({ type: 'stream_event', event: { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', name: 'Read' } } })
    child.say({ type: 'stream_event', event: { type: 'message_delta', usage: { output_tokens: 5 } } })
    await waitFor(() => seen.length >= 2, 'the status events')
    expect([...new Set(seen)]).toEqual(['asking'])
    expect(agent.status.state).toBe('asking')
    child.say({ type: 'result', duration_api_ms: 10 })
    await waitFor(() => !agent.busy, 'the turn to end')
    expect(agent.status.state).toBe('asking')
    manager.asks.answer('r1', 'deny')
    expect(agent.status.state).toBe('idle')
  })

  test('a request the CLI withdraws leaves the queue, with no reply and no log line', async () => {
    const { agent, child } = start('map-manager')
    child.say(request('r1', bash()))
    await open(1)
    child.say({ type: 'control_cancel_request', request_id: 'r1' })
    await open(0)
    child.say(request('r2', bash()))
    await open(1)
    manager.asks.answer('r2', 'allow')
    await waitFor(() => child.replies().length, 'the reply')
    expect(child.replies().map((r) => r.request_id)).toEqual(['r2'])
    expect(readFileSync(paths.asks, 'utf8').trim().split('\n')).toHaveLength(1)
    expect(agent.status.state).not.toBe('asking')
  })

  test('an input request of an MCP server waits too, and gets the filled values', async () => {
    const { child } = start('map-manager')
    child.say(
      request('r1', {
        subtype: 'elicitation',
        mcp_server_name: 'probe',
        message: 'Which colour?',
        requested_schema: { type: 'object', properties: { colour: { type: 'string' } } },
      }),
    )
    const [ask] = await open(1)
    expect(ask).toMatchObject({ convo: 'map-manager', tool: 'mcp:probe' })
    manager.asks.answer('r1', 'allow', 'For "colour": red', [['red']])
    await waitFor(() => child.replies().length, 'the reply')
    expect(child.replies()[0].response).toEqual({ action: 'accept', content: { colour: 'red' } })
  })

  test('a request of an unknown kind waits and is refused as an error', async () => {
    const { child } = start('map-manager')
    child.say(request('r1', { subtype: 'something_new' }))
    await open(1)
    manager.asks.answer('r1', 'allow')
    await waitFor(() => child.replies().length, 'the reply')
    expect(child.replies()[0]).toMatchObject({ subtype: 'error', request_id: 'r1' })
  })
})
