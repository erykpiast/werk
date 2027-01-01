// #chat-history: what the Flow view reads about the conversations, from real files.
import { beforeEach, describe, expect, test } from 'bun:test'
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import { chatPage, chatReaderRoutes, fromThisMachine, listChats, type LiveChat, PAGE, subagentPage } from './chat-reader.ts'
import { paths } from './project.ts'

const at = (i: number) => new Date(Date.UTC(2026, 11, 26, 10, 0, i)).toISOString()

function write(name: string, lines: object[]) {
  const dir = join(paths.convos, name)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'chat.jsonl'), lines.map((l, i) => JSON.stringify({ at: at(i), ...l })).join('\n') + '\n')
}

beforeEach(() => rmSync(paths.convos, { recursive: true, force: true }))

const row = (name: string, live: LiveChat[] = [], asks: any[] = []) => listChats(live, asks).find((c) => c.name === name)!

const mixed = [
  { from: 'you', text: 'compare two layouts', card: 'v0', own: true },
  { from: 'agent', text: '[t1 layout] It runs.', topic: { id: 't1' }, own: true },
  { from: 'tool', text: 'Bash cat SECRET', id: 'm:1' },
  { from: 'result', text: 'SECRET output' },
  { from: 'agent', text: 'SECRET report', id: 'm:x1' },
]

describe('the list', () => {
  test('a row holds the home card, the title, the counts and the latest reply', () => {
    write('plain', mixed)
    expect(row('plain')).toMatchObject({
      kind: 'chat',
      home: 'v0',
      title: 'compare two layouts',
      turns: 1,
      lines: 5,
      lastAt: at(4),
      preview: 'SECRET report',
      status: 'idle',
      dead: false,
      background: 0,
    })
  })

  test('the assistant log, and one that a clear left behind, hold no subagent line and no result', () => {
    for (const name of ['assistant', 'assistant-2']) {
      write(name, mixed)
      expect(row(name)).toMatchObject({ lines: 2, preview: 'It runs.' })
      expect(JSON.stringify(chatPage(name))).not.toContain('SECRET')
    }
  })

  test('a live agent gives the state, and an open question its first line', () => {
    write('busy', mixed)
    const live: LiveChat = {
      name: 'busy',
      home: 'how',
      status: { state: 'running' },
      dead: false,
      background: () => [{ id: '1', type: 'local_agent', description: 'x' }] as any,
    }
    expect(row('busy', [live], [{ convo: 'busy', label: 'rm -r a\nsecond line' }])).toMatchObject({
      home: 'how',
      status: 'running',
      background: 1,
      asking: 'rm -r a',
    })
  })

  test('a log that grew is read again', () => {
    write('grows', [{ from: 'you', text: 'one' }])
    expect(row('grows').turns).toBe(1)
    write('grows', [
      { from: 'you', text: 'one' },
      { from: 'you', text: 'two' },
    ])
    expect(row('grows').turns).toBe(2)
  })
})

describe('the pages of a log', () => {
  test('the last lines first, then the lines before them', () => {
    write(
      'long',
      Array.from({ length: PAGE + 30 }, (_, i) => ({ from: 'you', text: `line ${i}` })),
    )
    const last = chatPage('long')
    expect(last.messages).toHaveLength(PAGE)
    expect(last).toMatchObject({ start: 30, more: true, lines: PAGE + 30, turns: PAGE + 30 })
    const earlier = chatPage('long', last.start)
    expect(earlier.messages).toHaveLength(30)
    expect(earlier.messages[0].text).toBe('line 0')
    expect(earlier).toMatchObject({ start: 0, more: false })
  })

  test('a line that cannot be read does not lose the rest', () => {
    write('torn', [{ from: 'you', text: 'one' }])
    writeFileSync(join(paths.convos, 'torn', 'chat.jsonl'), `${readFileSync(join(paths.convos, 'torn', 'chat.jsonl'), 'utf8')}{"at":`)
    expect(chatPage('torn').messages).toHaveLength(1)
  })
})

function ask(url: string, from = '127.0.0.1', host = 'localhost:4000', method = 'GET', live: LiveChat[] = []) {
  const out = { status: 0, body: '' }
  const res = {
    writeHead: (status: number) => {
      out.status = status
    },
    end: (body: string) => {
      out.body = body
    },
  } as unknown as ServerResponse
  const req = { method, socket: { remoteAddress: from }, headers: { host } } as unknown as IncomingMessage
  const taken = chatReaderRoutes(req, res, new URL(url, 'http://localhost'), { list: () => live, asks: { open: () => [] } })
  return { taken, status: out.status, body: out.body ? JSON.parse(out.body) : null }
}

describe('the routes', () => {
  test('they answer this computer only', () => {
    write('mine', [{ from: 'you', text: 'private' }])
    for (const url of ['/api/chats', '/api/chats/log?convo=mine']) {
      expect(ask(url).status).toBe(200)
      expect(ask(url, '::1', '[::1]:4000').status).toBe(200)
      for (const [from, host] of [
        ['192.168.1.20', 'localhost:4000'],
        ['127.0.0.1', 'evil.example:4000'],
      ]) {
        const refused = ask(url, from, host)
        expect(refused.status).toBe(403)
        expect(JSON.stringify(refused.body)).not.toContain('private')
      }
    }
    expect(fromThisMachine({ socket: { remoteAddress: '::ffff:127.0.0.1' }, headers: { host: '127.0.0.1' } })).toBe(true)
  })

  test('they change nothing, and a name is never a path', () => {
    write('kept', [{ from: 'you', text: 'one' }])
    const before = readdirSync(paths.convos, { recursive: true }).sort()
    ask('/api/chats')
    ask('/api/chats/log?convo=kept')
    for (const name of ['absent', '..', '../..', 'a%2Fb', '.hidden', '']) expect(ask(`/api/chats/log?convo=${name}`).status).toBe(404)
    expect(readdirSync(paths.convos, { recursive: true }).sort()).toEqual(before)
    expect(existsSync(join(paths.convos, 'absent'))).toBe(false)
  })

  test('a position that is no number is refused, and other requests are not theirs', () => {
    write('kept', [{ from: 'you', text: 'one' }])
    expect(ask('/api/chats/log?convo=kept&before=x').status).toBe(400)
    expect(ask('/api/chats/log?convo=kept&before=0').body.messages).toEqual([])
    expect(ask('/api/chats', '127.0.0.1', 'localhost', 'POST').taken).toBe(false)
    expect(ask('/api/graph').taken).toBe(false)
  })

  test('a live chat with no file yet has an empty log', () => {
    const live: LiveChat = { name: 'new', home: null, status: { state: 'idle' }, dead: false, background: () => [] }
    expect(ask('/api/chats/log?convo=new', '127.0.0.1', 'localhost', 'GET', [live]).body).toMatchObject({ messages: [], more: false })
    expect(existsSync(join(paths.convos, 'new'))).toBe(false)
  })
})

// #chat-subagent-logs: the subagents of the assistant, in the list and in the log route.
describe('subagents', () => {
  const record = (i: number, from: string, text: string) =>
    JSON.stringify({ at: at(i), parent: 'toolu_a', name: '[t1] compare', from, text }) + '\n'
  const records = (name = 'assistant') => join(paths.convos, name, 'subagents.jsonl')
  const setUp = () => {
    write('assistant', [
      { from: 'you', text: 'go', own: true },
      { from: 'tool', text: 'Agent [t1] compare', toolUse: 'toolu_a', topic: { id: 't1' }, own: true },
    ])
    writeFileSync(records(), record(2, 'tool', 'Bash ls') + record(3, 'result', 'two files'))
  }
  const live = (running: boolean): LiveChat => ({
    name: 'assistant',
    home: '~home',
    status: { state: 'idle' },
    dead: false,
    background: () =>
      running ? ([{ id: 'x', type: 'local_agent', description: '[t1] compare', own: true }] as ReturnType<LiveChat['background']>) : [],
  })

  test('the list holds a row for each, with the state that the agent reports', () => {
    setUp()
    expect(row('assistant/toolu_a', [live(true)])).toMatchObject({
      kind: 'subagent',
      title: 'compare',
      home: '~home',
      lines: 2,
      preview: 'Bash ls',
      sub: { of: 'assistant', running: true, topic: { id: 't1' } },
    })
    expect(row('assistant/toolu_a')).toMatchObject({ preview: '', sub: { running: false } })
  })

  test('a run gives its lines with an id each, and the lines after a position', () => {
    setUp()
    const page = subagentPage('assistant', 'toolu_a', [])!
    expect(page).toMatchObject({ start: 0, more: false, next: 2, lines: 2 })
    expect(page.messages[0]).toEqual({ at: at(2), from: 'tool', text: 'Bash ls', id: 'toolu_a:0' })
    appendFileSync(records(), record(4, 'agent', 'done') + '{"at":')
    const more = subagentPage('assistant', 'toolu_a', [], undefined, page.next)!
    expect(more.messages.map((m) => m.text)).toEqual(['done'])
    expect(more.next).toBe(3)
    expect(subagentPage('assistant', 'toolu_a', [], 1)!.messages).toHaveLength(1)
    expect(subagentPage('assistant', 'nope', [])).toBeUndefined()
  })

  test('a clear moves the runs to the cleared log, and the new one starts empty', () => {
    setUp()
    row('assistant/toolu_a')
    renameSync(join(paths.convos, 'assistant'), join(paths.convos, 'assistant-1'))
    write('assistant', [])
    expect(row('assistant-1/toolu_a')).toMatchObject({ lines: 2 })
    expect(row('assistant/toolu_a')).toBeUndefined()
  })

  test('the log route answers for a run, refuses a bad position, and only the assistant has runs', () => {
    setUp()
    write('plain', [{ from: 'tool', text: 'Agent x', toolUse: 'toolu_b' }])
    const ask = (query: string) => {
      let status = 0
      let body = ''
      const res = { writeHead: (s: number) => (status = s), end: (b: string) => (body = b) } as unknown as ServerResponse
      const req = { method: 'GET', socket: { remoteAddress: '127.0.0.1' }, headers: { host: 'localhost:1' } } as unknown as IncomingMessage
      chatReaderRoutes(req, res, new URL(`http://x/api/chats/log?${query}`), { list: () => [], asks: { open: () => [] } })
      return { status, body: JSON.parse(body) }
    }
    expect(ask('convo=assistant/toolu_a').body.messages).toHaveLength(2)
    expect(ask('convo=assistant/toolu_a&after=1').body.messages).toHaveLength(1)
    expect(ask('convo=assistant/toolu_a&after=x').status).toBe(400)
    expect(ask('convo=assistant/missing').status).toBe(404)
    expect(ask('convo=plain/toolu_b').status).toBe(404)
    expect(ask('convo=../toolu_a').status).toBe(404)
  })

  test('a line that a subagent writes signals the pages, after the first read of the list', async () => {
    setUp()
    const events: string[] = []
    const res = { writeHead: () => {}, end: () => {} } as unknown as ServerResponse
    const req = { method: 'GET', socket: { remoteAddress: '127.0.0.1' }, headers: { host: 'localhost:1' } } as unknown as IncomingMessage
    const project = { list: () => [], asks: { open: () => [] } }
    for (let i = 0; i < 2; i++) chatReaderRoutes(req, res, new URL('http://x/api/chats'), project, (e) => events.push(e))
    // The watch needs a moment before it sees a write.
    await Bun.sleep(200)
    appendFileSync(records(), record(5, 'agent', 'more'))
    const until = Date.now() + 5000
    while (!events.length && Date.now() < until) await Bun.sleep(50)
    expect(events).toEqual(['subagents'])
  })
})
