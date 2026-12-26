// The assistant conversation and the map manager feed, against a stand-in child:
// #chat-assistant (its own role and prompt), #chat-assistant-topics (the topic field on each
// reply block, and the topic stamped on a late subagent result), and #map-manager (one
// request at a time, in arrival order).
import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { EventEmitter } from 'node:events'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { PassThrough } from 'node:stream'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { type ChatMessage, keepSentTopic, readChatLog, type SpawnChild } from './agent.ts'
import { topicThread } from './topic-thread.ts'
import { ConvoManager } from './convo-manager.ts'
import { appendQueue, readQueue } from './map-queue.ts'
import { MapManagerFeed } from './map-manager-feed.ts'
import { paths } from './project.ts'
import { waitFor } from './test/harness.ts'

const scratch = dirname(dirname(paths.log))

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
}

type Launch = { child: FakeChild; args: string[]; convo?: string; role?: string }
let launches: Launch[]
let manager: ConvoManager

beforeEach(() => {
  rmSync(paths.convos, { recursive: true, force: true })
  rmSync(join(paths.werk, 'map-requests.jsonl'), { force: true })
  launches = []
  const spawnChild: SpawnChild = (_cmd, args, opts) => {
    const child = new FakeChild()
    launches.push({ child, args, convo: opts.convo, role: opts.role })
    return child as unknown as ChildProcessWithoutNullStreams
  }
  manager = new ConvoManager(scratch, ['Read'], false, { spawnChild })
})

afterEach(() => manager.stopAll())

const flag = (args: string[], name: string) => args[args.indexOf(name) + 1]

/** Messages the agent emitted, collected from now on. */
function heard(agent: { onMessage: (cb: (m: ChatMessage) => void) => unknown }) {
  const out: ChatMessage[] = []
  agent.onMessage((m) => out.push(m))
  return out
}

/** Send one message to the assistant and start its child. */
function startAssistant() {
  const agent = manager.assistant()
  const said = heard(agent)
  agent.send('compare two layouts, and retries are three')
  const child = launches.at(-1)!.child
  child.say({ type: 'system', subtype: 'init', session_id: 'sess-a' })
  return { agent, said, child }
}

describe('the assistant conversation (#chat-assistant)', () => {
  test('its agent carries the assistant role and its own prompt; the map manager has its own', () => {
    startAssistant()
    expect(launches[0].role).toBe('assistant')
    expect(flag(launches[0].args, '--append-system-prompt')).toContain('You are the assistant inside werk')
    manager.mapManager().send('Map request r1')
    expect(launches[1].role).toBe('map-manager')
    expect(flag(launches[1].args, '--append-system-prompt')).toContain('You are the map manager')
  })

  test('a fork never takes a name that gives a special kind', () => {
    expect(manager.startEmpty('assistant').name).toBe('assistant-2')
    expect(manager.startEmpty('map-manager').name).toBe('map-manager-2')
    expect(manager.startEmpty('assistant-2').role).toBe('chat')
  })
})

describe('topics (#chat-assistant-topics)', () => {
  test('a reply that touches two topics becomes two blocks, each with its topic field', async () => {
    const { said, child } = startAssistant()
    child.say({
      type: 'assistant',
      message: {
        id: 'm1',
        content: [{ type: 'text', text: '[t1 board-layout] A prototyper runs.\n[t2 retries] Sent to the map manager.' }],
      },
    })
    await waitFor(() => said.filter((m) => m.from === 'agent').length === 2, 'two blocks')
    const blocks = said.filter((m) => m.from === 'agent')
    expect(blocks.map((m) => m.topic)).toEqual([
      { id: 't1', slug: 'board-layout' },
      { id: 't2', slug: 'retries' },
    ])
    expect(new Set(blocks.map((m) => m.id)).size).toBe(2)
  })

  test('a late subagent result carries the topic of the call that started it, in a turn of its own', async () => {
    const { said, child } = startAssistant()
    const call = { type: 'tool_use', id: 'toolu_1', name: 'Agent', input: { description: '[t1] compare layouts', run_in_background: true } }
    child.say({ type: 'assistant', message: { id: 'm1', content: [call] } })
    child.say({ type: 'result', duration_api_ms: 10 })
    await waitFor(() => said.some((m) => m.done), 'the turn to end')
    expect(said.find((m) => m.from === 'tool')).toMatchObject({ topic: { id: 't1' }, toolUse: 'toolu_1' })
    child.say({
      type: 'system',
      subtype: 'task_notification',
      task_id: 'task-9',
      tool_use_id: 'toolu_1',
      status: 'completed',
      summary: 'done',
    })
    const late = await waitFor(() => said.find((m) => m.late), 'the late result')
    expect(late).toMatchObject({ from: 'system', text: '◀ compare layouts', topic: { id: 't1' }, late: true })
    expect(late.turn).toMatch(/^late-/)
    // The same task reported again, as a message of its own, adds nothing.
    child.say({ type: 'user', message: { content: '<task-notification><task-id>task-9</task-id></task-notification>' } })
    await Bun.sleep(20)
    expect(said.filter((m) => m.late)).toHaveLength(1)
  })

  test('a task known only from the running list gets its topic from its description', async () => {
    const { said, child } = startAssistant()
    child.say({
      type: 'system',
      subtype: 'background_tasks_changed',
      tasks: [{ task_id: 'task-3', task_type: 'agent', description: '[t4] research export' }],
    })
    child.say({
      type: 'user',
      message: {
        content: [{ type: 'text', text: '<task-notification><task-id>task-3</task-id><status>failed</status></task-notification>' }],
      },
    })
    const late = await waitFor(() => said.find((m) => m.late), 'the late result')
    expect(late).toMatchObject({ text: '◀ research export (failed)', topic: { id: 't4' } })
  })

  test('a task started by a call takes the call topic, also after a restart of the server', async () => {
    const { child } = startAssistant()
    child.say({
      type: 'assistant',
      message: { id: 'm1', content: [{ type: 'tool_use', id: 'toolu_7', name: 'Task', input: { description: '[t2] draft the card' } }] },
    })
    child.say({ type: 'result', duration_api_ms: 10 })
    await waitFor(() => readFileSync(join(paths.convos, 'assistant', 'chat.jsonl'), 'utf8').includes('toolu_7'), 'the call in the chat log')
    manager.stopAll()
    // A new server: the call is known only from the chat log.
    const again = new ConvoManager(scratch, ['Read'], false, {
      spawnChild: (_c, args, opts) => {
        const c = new FakeChild()
        launches.push({ child: c, args, convo: opts.convo, role: opts.role })
        return c as unknown as ChildProcessWithoutNullStreams
      },
    })
    manager = again
    const agent = again.assistant()
    const said = heard(agent)
    agent.send('next')
    const c = launches.at(-1)!.child
    c.say({ type: 'system', subtype: 'init', session_id: 'sess-a' })
    c.say({ type: 'system', subtype: 'task_started', task_id: 'task-5', tool_use_id: 'toolu_7' })
    c.say({ type: 'system', subtype: 'task_notification', task_id: 'task-5', status: 'completed' })
    const late = await waitFor(() => said.find((m) => m.late), 'the late result')
    expect(late).toMatchObject({ text: '◀ draft the card', topic: { id: 't2' } })
  })

  test('a normal tab reads no topic', async () => {
    const agent = manager.main()
    const said = heard(agent)
    agent.send('hi')
    const child = launches.at(-1)!.child
    child.say({ type: 'system', subtype: 'init', session_id: 'sess-m' })
    child.say({ type: 'assistant', message: { id: 'm1', content: [{ type: 'text', text: '[t1 x] hello\n[t2 y] there' }] } })
    await waitFor(() => said.some((m) => m.from === 'agent'), 'the reply')
    expect(said.filter((m) => m.from === 'agent')).toEqual([expect.not.objectContaining({ topic: expect.anything() })])
  })
})

describe('subagent output stays out of the assistant chat (#chat-assistant)', () => {
  // The shapes the CLI writes for a subagent: its events name the call that started it, and
  // its own tasks say a subagent owns them.
  const SCRIPT = "cat > sim.ts <<'EOF'\nconsole.log('secret')\nEOF"
  const sub = (type: 'assistant' | 'user', content: unknown[]) => ({
    type,
    parent_tool_use_id: 'toolu_1',
    task_description: '[t1] compare layouts',
    message: { id: 'sub-1', content, usage: { input_tokens: 999, output_tokens: 1 } },
  })
  const owned = { owned_by_subagent: true, task_id: 'bash-1', tool_use_id: 'toolu_sub', parent_task_id: 'agent-1' }
  const agentTask = { task_id: 'agent-1', task_type: 'local_agent', description: '[t1] compare layouts' }
  const bashTask = { task_id: 'bash-1', task_type: 'local_bash', description: SCRIPT, parent_task_id: 'agent-1' }

  function runSubagent(child: FakeChild) {
    child.say({
      type: 'assistant',
      message: {
        id: 'm1',
        content: [{ type: 'tool_use', id: 'toolu_1', name: 'Agent', input: { description: '[t1] compare layouts' } }],
      },
    })
    child.say({ type: 'system', subtype: 'task_started', task_id: 'agent-1', tool_use_id: 'toolu_1', is_backgrounded: true })
    child.say(sub('assistant', [{ type: 'text', text: 'secret plan of the subagent' }]))
    child.say(sub('assistant', [{ type: 'tool_use', id: 'toolu_sub', name: 'Bash', input: { command: SCRIPT } }]))
    child.say({ type: 'system', subtype: 'background_tasks_changed', tasks: [agentTask, bashTask] })
    child.say({ type: 'system', subtype: 'task_started', ...owned, description: SCRIPT, is_backgrounded: false })
    child.say({ type: 'system', subtype: 'task_notification', ...owned, status: 'completed', summary: SCRIPT })
    child.say(sub('user', [{ type: 'tool_result', tool_use_id: 'toolu_sub', content: 'secret output' }]))
  }

  test('no line, late result or task name of a subagent reaches the pane, and its run is kept', async () => {
    const { agent, said, child } = startAssistant()
    runSubagent(child)
    child.say({ type: 'result', duration_api_ms: 10 })
    await waitFor(() => said.some((m) => m.done), 'the turn to end')
    expect(said.filter((m) => m.from !== 'system').map((m) => m.from)).toEqual(['you', 'tool'])
    expect(JSON.stringify([said, agent.history(), agent.background()])).not.toMatch(/secret|sim\.ts/)
    expect(said.filter((m) => m.late)).toHaveLength(0)
    expect(agent.context().used).toBe(0)
    expect(agent.background().map((t) => t.description)).toEqual(['[t1] compare layouts'])
    const kept = readFileSync(join(paths.convos, 'assistant', 'subagents.jsonl'), 'utf8')
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l))
    expect(kept.map((l) => [l.from, l.parent, l.name])).toEqual([
      ['agent', 'toolu_1', '[t1] compare layouts'],
      ['tool', 'toolu_1', '[t1] compare layouts'],
      ['result', 'toolu_1', '[t1] compare layouts'],
    ])
    expect(kept[2].text).toBe('secret output')
  })

  test('a task that outlives its subagent keeps the line, under the name of the subagent', async () => {
    const { agent, child } = startAssistant()
    runSubagent(child)
    child.say({ type: 'system', subtype: 'background_tasks_changed', tasks: [bashTask] })
    await waitFor(() => agent.background()[0]?.id === 'agent-1', 'the list without the subagent')
    expect(agent.background()).toEqual([{ id: 'agent-1', type: 'local_agent', description: '[t1] compare layouts', own: true }])
  })

  test('a permission request of a subagent still reaches the person', async () => {
    const { child } = startAssistant()
    runSubagent(child)
    child.say({
      type: 'control_request',
      request_id: 'req-1',
      request: { subtype: 'can_use_tool', tool_name: 'Bash', input: { command: 'curl example.com' }, agent_id: 'agent-1' },
    })
    const ask = await waitFor(() => manager.asks.open()[0], 'the open question')
    expect(ask).toMatchObject({ convo: 'assistant', tool: 'Bash' })
    manager.asks.answer(ask.id, 'deny')
  })

  test('a result of the assistant shows only when it is the answer of the person', async () => {
    const { agent, child } = startAssistant()
    child.say({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'x', content: 'a report' }] } })
    child.say({ type: 'result', duration_api_ms: 10 })
    await waitFor(() => readFileSync(join(paths.convos, 'assistant', 'chat.jsonl'), 'utf8').includes('"done":true'), 'the turn to end')
    expect(agent.history().filter((m) => m.from === 'result')).toEqual([])
  })

  test('an older log that mixes subagent lines in shows the assistant alone, past 200 such lines', () => {
    const line = (m: object) => `${JSON.stringify({ at: 'then', ...m })}\n`
    const leak = line({ from: 'tool', text: 'Bash cat secret', id: 'm9:x1' }) + line({ from: 'result', text: 'secret output' })
    mkdirSync(join(paths.convos, 'assistant'), { recursive: true })
    writeFileSync(
      join(paths.convos, 'assistant', 'chat.jsonl'),
      line({ from: 'you', text: 'first message' }) +
        leak.repeat(150) +
        line({ from: 'system', text: '\u25c0 secret script', late: true }) +
        line({ from: 'agent', text: 'secret note', id: 'm9:x2' }) +
        line({ from: 'agent', text: '[t1 a] reply', id: 'm1:0', topic: { id: 't1' } }),
    )
    expect(
      manager
        .assistant()
        .history()
        .map((m) => m.text),
    ).toEqual(['first message', '[t1 a] reply'])
  })
})

describe('the view of one topic (#chat-assistant-topics)', () => {
  const file = (name: string) => join(paths.convos, name, 'chat.jsonl')
  const seed = (name: string, lines: object[]) => {
    mkdirSync(dirname(file(name)), { recursive: true })
    writeFileSync(file(name), lines.map((m) => `${JSON.stringify({ at: 'then', ...m })}\n`).join(''))
  }
  const topic = { id: 't2', slug: 'retries' }

  test('a message sent from a topic carries it in the log, and the assistant is told', () => {
    seed('assistant', [{ from: 'agent', text: '[t2 retries] Three.', topic, own: true }])
    const agent = manager.assistant()
    const said = heard(agent)
    agent.send('make it four', undefined, [], 'turn-1', 'typed', 't2')
    expect(said[0]).toMatchObject({ from: 'you', text: 'make it four', topic })
    expect(launches.at(-1)!.child.heard.join('')).toContain('Sent from the view of topic t2 retries. Reply under this topic.')
  })

  test('a live agent older than the code stores no topic, and the sent message still stays in the view', () => {
    seed('assistant', [{ from: 'agent', text: '[t2 retries] Three.', topic, own: true }])
    // The agent that a hot reload keeps: its send takes no topic.
    manager.assistant().send('make it four', undefined, [], 'turn-1', 'typed')
    const view = () => topicThread(readChatLog(file('assistant')), 't2').messages.map((m) => m.text)
    expect(view()).toEqual(['[t2 retries] Three.'])
    keepSentTopic(file('assistant'), 'turn-1', 't2')
    expect(view()).toEqual(['[t2 retries] Three.', 'make it four'])
  })

  test('an agent that stored the topic gets no second line for it', () => {
    const agent = manager.assistant()
    agent.send('make it four', undefined, [], 'turn-1', 'typed', 't2')
    const before = readFileSync(file('assistant'), 'utf8')
    keepSentTopic(file('assistant'), 'turn-1', 't2')
    expect(readFileSync(file('assistant'), 'utf8')).toBe(before)
  })

  test('a normal tab takes no topic', () => {
    const agent = manager.main()
    const said = heard(agent)
    agent.send('hi', undefined, [], 'turn-1', 'typed', 't2')
    expect(said[0]).not.toHaveProperty('topic')
    expect(launches.at(-1)!.child.heard.join('')).not.toContain('view of topic')
  })

  test('a cleared assistant hears which topic numbers are taken', () => {
    seed('assistant-2', [{ from: 'agent', text: '[t4 x] a', topic: { id: 't4' }, own: true }])
    manager.assistant().send('a new subject')
    expect(launches.at(-1)!.child.heard.join('')).toContain('A new topic starts at t5.')
  })

  test('a late result finds the topic of a call that is older than the last 200 lines', async () => {
    seed('assistant', [
      { from: 'tool', text: 'Agent [t2] draft the card', topic, toolUse: 'toolu_old', own: true },
      ...Array.from({ length: 250 }, () => ({ from: 'agent', text: 'x', own: true })),
    ])
    const { said, child } = startAssistant()
    child.say({ type: 'system', subtype: 'task_notification', task_id: 'task-old', tool_use_id: 'toolu_old', status: 'completed' })
    const late = await waitFor(() => said.find((m) => m.late), 'the late result')
    expect(late).toMatchObject({ text: '◀ draft the card', topic })
  })
})

describe('the map manager feed (#map-manager)', () => {
  const request = (id: string, brief: string) => ({ type: 'request' as const, id, at: 'now', brief, convo: 'assistant' })

  test('sends one request at a time, in arrival order, and the next only after the turn ends', async () => {
    appendQueue(request('r1', 'Retries are three'))
    appendQueue(request('r2', 'Exports are CSV'))
    const feed = new MapManagerFeed(manager, { pollMs: 60_000 })
    feed.tick()
    const child = launches[0].child
    child.say({ type: 'system', subtype: 'init', session_id: 'sess-mm' })
    await waitFor(() => child.heard.join('').includes('Retries are three'), 'the first request')
    expect(readQueue().map((r) => r.state)).toEqual(['running', 'waiting'])
    feed.tick()
    await Bun.sleep(20)
    expect(child.heard.join('')).not.toContain('Exports are CSV')
    child.say({ type: 'result', duration_api_ms: 10 })
    await waitFor(() => child.heard.join('').includes('Exports are CSV'), 'the second request')
    expect(readQueue().map((r) => r.state)).toEqual(['done', 'running'])
    feed.stop()
  })

  test('a request an earlier server left running is sent again first', async () => {
    appendQueue(request('r1', 'Retries are three'))
    appendQueue({ type: 'started', id: 'r1', at: 'now' })
    appendQueue(request('r2', 'Exports are CSV'))
    const feed = new MapManagerFeed(manager, { pollMs: 60_000 })
    feed.tick()
    const child = launches[0].child
    await waitFor(() => child.heard.join('').includes('Retries are three'), 'the first request again')
    expect(child.heard.join('')).not.toContain('Exports are CSV')
    feed.stop()
  })

  test('an empty queue starts no agent', () => {
    const feed = new MapManagerFeed(manager, { pollMs: 60_000 })
    feed.start()
    feed.start()
    expect(launches).toHaveLength(0)
    feed.stop()
  })
})
