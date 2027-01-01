// The journal (#prin-log): what a person can still read after a failed run.
import { describe, expect, test } from 'bun:test'
import { spawn } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { Agent, readChatLog } from './agent.ts'
import { boardRoutes } from './board-routes.ts'
import { appendBoard, readBoard } from './board.ts'
import { journal, journalHealth, stopAsker, askStop, transcribe } from './journal.ts'
import { trackProcess } from './journal-process.ts'
import { fakeClaude, git, makeRepo, runCli, writeLog } from './testing/fixture.ts'
import { scratchDir, serveScratch, waitFor } from './test/harness.ts'
import { testPort } from './test/test-ports.ts'

/** The fields of a journal or transcript line that a test reads. */
type Line = {
  at: string
  kind: string
  pid: number
  type: string
  seq: number
  ticket: string
  text: string
  answer: string
  stderr: string
  stdout: string
  prompt: { chars: number; file: string }
  args: { file: string }
  parent_tool_use_id: string
  message: { content: [{ content: string; input: { command: string } }] }
}

function project() {
  const werk = join(scratchDir(), '.werk')
  mkdirSync(werk)
  return werk
}

const lines = (werk: string, file = 'journal.jsonl'): Line[] => {
  const path = join(werk, 'journal', file)
  if (!existsSync(path)) return []
  return readFileSync(path, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Line)
}
const read = (werk: string, file: string) => readFileSync(join(werk, 'journal', file), 'utf8')

describe('the journal (#prin-log)', () => {
  test('Git cannot see anything in its folder', () => {
    const repo = makeRepo()
    const werk = join(repo, '.werk')
    mkdirSync(werk)
    // The repository's own ignore file says nothing about .werk.
    Bun.spawnSync(['sh', '-c', ': > .gitignore && git commit -qam open'], { cwd: repo })
    journal('note', { text: 'x' }, { werk })
    transcribe('chats/main.jsonl', { text: 'y' }, { werk })
    expect(git(repo, 'status', '--porcelain', '--untracked-files=all').trim()).toBe('')
  })

  test('it makes no map folder where there is none', () => {
    const werk = join(scratchDir(), '.werk')
    journal('note', {}, { werk })
    expect(existsSync(werk)).toBe(false)
  })

  test('lines stay in the order they were written, with their time and process', () => {
    const werk = project()
    journal('one', {}, { werk })
    journal('two', { ticket: 'r/01' }, { werk })
    const [a, b] = lines(werk)
    expect([a!.kind, b!.kind, b!.ticket, a!.pid]).toEqual(['one', 'two', 'r/01', process.pid])
    expect(Date.parse(a!.at)).toBeLessThanOrEqual(Date.parse(b!.at))
  })

  test('a long value goes whole to a detail file that the line names', () => {
    const werk = project()
    const prompt = 'word '.repeat(2000)
    journal('session.started', { prompt, args: [prompt] }, { werk })
    const [line] = lines(werk)
    expect(line!.prompt.chars).toBe(prompt.length)
    expect(read(werk, line!.prompt.file)).toBe(prompt)
    expect(JSON.parse(read(werk, line!.args.file))).toEqual([prompt])
  })

  test('a failed write throws nothing, is counted, and leaves a line that says what was lost', () => {
    const werk = project()
    journal('before', {}, { werk })
    const file = join(werk, 'journal', 'journal.jsonl')
    const had = journalHealth().lost
    chmodSync(file, 0o444)
    expect(() => journal('during', {}, { werk })).not.toThrow()
    chmodSync(file, 0o644)
    expect(journalHealth().lost).toBe(had + 1)
    journal('after', {}, { werk })
    expect(lines(werk).map((l) => l.kind)).toEqual(['before', 'after', 'journal.lost'])
    expect(lines(werk).at(-1)).toMatchObject({ count: 1 })
  })

  test('a process leaves its start, all of its stderr and its end', async () => {
    const werk = project()
    const args = ['-c', 'echo first >&2; echo out; echo \'{"total_cost_usd": 0.5}\'; printf last >&2; exit 3']
    const proc = spawn('sh', args, { stdio: ['ignore', 'pipe', 'pipe'] })
    trackProcess(proc, { what: 'probe', cmd: 'sh', args, werk, stdout: true })
    await new Promise((r) => proc.on('close', r))
    const [start, end] = lines(werk)
    expect(start).toMatchObject({ kind: 'process.started', what: 'probe', cmd: 'sh', args })
    expect(end).toMatchObject({ kind: 'process.ended', code: 3, costUsd: 0.5 })
    expect(read(werk, start!.stderr)).toBe('first\nlast')
    expect(read(werk, start!.stdout)).toContain('out\n')
  })

  test('a process that cannot start says why', async () => {
    const werk = project()
    const proc = spawn('no-such-program-of-werk', [], { stdio: 'ignore' })
    trackProcess(proc, { what: 'probe', cmd: 'no-such-program-of-werk', werk })
    await waitFor(() => lines(werk).find((l) => l.kind === 'process.failed'), 'the failure line')
  })

  test('a command leaves its arguments, its refusal and its exit code', async () => {
    const repo = makeRepo()
    writeLog(repo, [{ id: 'root' }])
    const r = await runCli(repo, fakeClaude([]), ['show', 'no-such-card'])
    expect(r.code).not.toBe(0)
    const all = lines(join(repo, '.werk'))
    expect(all[0]).toMatchObject({ kind: 'command.started', argv: ['show', 'no-such-card'] })
    expect(all.find((l) => l.kind === 'output')!.text).toContain('no-such-card')
    expect(all.at(-1)).toMatchObject({ kind: 'command.ended', code: r.code })
  })

  test('a write of a card is a line that points at the map log', async () => {
    const repo = makeRepo()
    writeLog(repo, [{ id: 'root' }])
    await runCli(repo, fakeClaude([]), ['say', 'root', 'a note'])
    const event = lines(join(repo, '.werk')).find((l) => l.kind === 'event')!
    expect(event).toMatchObject({ log: 'map', event: 'note.added', about: { node: 'root' } })
    expect(event.seq).toBeGreaterThan(0)
    expect(JSON.stringify(event)).not.toContain('a note')
  })

  test('who asks a run to stop is kept for the run', () => {
    const werk = project()
    expect(stopAsker('r1', 0, werk)).toBeUndefined()
    const before = Date.now()
    askStop('r1', 'you', { werk })
    expect(stopAsker('r1', before, werk)).toBe('the person')
    askStop('r1', 'agent', { werk })
    expect(stopAsker('r1', before, werk)).toBe('an agent')
    expect(stopAsker('r1', Date.now() + 1000, werk)).toBeUndefined()
    expect(readdirSync(join(werk, 'journal', 'stop'))).toEqual(['r1.json'])
  })

  test('a run that was killed gets its end from whoever finds it dead', async () => {
    const dir = scratchDir()
    const boardPath = join(dir, '.werk', 'board.jsonl')
    const dead = Bun.spawn(['true'])
    await dead.exited
    appendBoard('run.started', { run: 'r', pid: dead.pid }, { path: boardPath })
    const routes = boardRoutes({ boardPath, ticketsDir: join(dir, '.werk', 'tickets'), cwd: dir })
    routes.reap()
    routes.reap()
    const ends = readBoard(boardPath).filter((e) => e.type === 'run.ended')
    expect(ends).toHaveLength(1)
    expect(ends[0]!.payload).toMatchObject({ run: 'r', end: 'error', detail: `the run process ${dead.pid} is gone and wrote no end` })
  })

  test('the chat keeps each tool call whole, a subagent’s too, and the chat log stays short', async () => {
    const werk = process.env.WERK_LOG!.replace(/\/log\.jsonl$/, '')
    const name = `journal-${process.pid}`
    const dir = scratchDir()
    const stdin = new PassThrough()
    const stdout = new PassThrough()
    const stderr = new PassThrough()
    const child = Object.assign(createServer(), { stdin, stdout, stderr, kill: () => true, pid: 1 })
    const agent = new Agent(dir, ['Read'], false, undefined, { name, dir, role: 'assistant', spawnChild: () => child as never })
    const command = `echo ${'long '.repeat(500)}\nsecond line`
    const result = 'r'.repeat(9000)
    const call = { type: 'tool_use', id: 't1', name: 'Bash', input: { command } }
    const say = (e: object) => stdout.write(`${JSON.stringify(e)}\n`)
    agent.send('do it')
    say({ type: 'assistant', message: { id: 'm1', content: [call] } })
    say({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: result }] } })
    say({ type: 'assistant', parent_tool_use_id: 't0', message: { id: 'm2', content: [call] } })
    const kept = () => lines(werk, `chats/${name}.jsonl`)
    await waitFor(() => kept().length >= 4, 'the four records')
    expect(kept().map((l) => l.type)).toEqual(['werk_sent', 'assistant', 'user', 'assistant'])
    expect(kept()[1]!.message.content[0].input.command).toBe(command)
    expect(kept()[2]!.message.content[0].content).toBe(result)
    expect(kept()[3]!.parent_tool_use_id).toBe('t0')
    const log = () => readChatLog(join(dir, 'chat.jsonl')).find((m) => m.from === 'result')
    expect((await waitFor(log, 'the chat log line')).text).toHaveLength(4000)
    agent.stop()
  })

  test('the server records a request that asks for a change, with its answer when it fails', async () => {
    const s = await serveScratch(testPort(7))
    try {
      const res = await fetch(`${s.url}/api/chat`, { method: 'POST', headers: s.auth, body: JSON.stringify({ text: '' }) })
      expect(res.status).toBe(400)
      await fetch(`${s.url}/api/graph`)
      const requests = () => lines(s.werk).filter((l) => l.kind === 'request')
      await waitFor(() => requests().length, 'the request line')
      expect(requests()).toHaveLength(1)
      expect(requests()[0]).toMatchObject({ method: 'POST', status: 400, body: '{"text":""}' })
      expect(requests()[0]!.answer).toContain('a message needs text or an image')
      expect(lines(s.werk).map((l) => l.kind)).toContain('server.started')
    } finally {
      await s.stop()
    }
    expect(lines(s.werk).map((l) => l.kind)).toContain('server.stopped')
  })
})
