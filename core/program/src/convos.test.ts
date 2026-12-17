import { afterEach, expect, test } from 'bun:test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { serializeLine } from '@werk/chat'
import { mapPaths } from './mapfolder.ts'
import { serve, tmpProject, werk } from './testkit.ts'

const cleanups: (() => void | Promise<void>)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

const T = '2026-01-01T00:00:00Z'
const spoken = (text: string, over: Record<string, string> = {}) => ({ speaker: 'person', at: T, session: 'sess1234', kind: 'spoken', text, ...over })

/** A project with a chat log named `chat` and a card #x. */
async function open(lines: object[]) {
  const project = tmpProject('shop')
  cleanups.push(project.dispose)
  const server = await serve(project.dir)
  cleanups.push(server.stop)
  const paths = mapPaths(project.dir)
  mkdirSync(paths.chat, { recursive: true })
  writeFileSync(join(paths.chat, 'chat.jsonl'), lines.map((line) => serializeLine(line as never)).join(''))
  const run = (...args: string[]) => werk(project.dir, args)
  await run('add', 'x', '--title', 'X')
  const log = () => readFileSync(paths.log, 'utf8').split('\n').filter(Boolean).length
  return { run, log, dir: project.dir }
}

const LOG = [
  spoken('hello'),
  spoken('We pick a grid.', { speaker: 'agent' }),
  spoken('the grid wins, and the grid is faster.'),
  { ...spoken('seats are billed'), kind: 'tool_result' },
  spoken('Unique words here.', { session: '' }),
]

test('a unique phrase becomes an excerpt ghost with its zero-based message and span printed, and show prints the pointer', async () => {
  const { run } = await open(LOG)
  const quoted = await run('quote', 'x', 'chat', 'pick a grid')
  expect(quoted.code).toBe(0)
  expect(quoted.out).toContain('proposed the excerpt #x:ex1 for #x')
  expect(quoted.out).toContain('message 1, span 3 to 14, agent, session sess1234')
  const shown = (await run('show', 'x:ex1')).out
  expect(shown).toContain('kind: excerpt')
  expect(shown).toContain('status: decided (proposed)')
  expect(shown).toContain('quoted from: conversation chat, message 1, span 3 to 14')
  expect((await run('show', 'x')).out).toContain('#x --supported_by--> #x:ex1 (held)')
  expect((await run('quote', 'x', 'chat', '--text', 'We pick')).out).toContain('#x:ex2')
})

test('accepting the citing card accepts the excerpt with it', async () => {
  const { run } = await open(LOG)
  await run('quote', 'x', 'chat', '--text', 'pick a grid')
  expect((await run('accept', 'x', '--actor', 'you')).out).toBe('accepted #x, #x:ex1\n')
  expect((await run('show', 'x:ex1')).out).toContain('status: decided\n')
})

test('words in two messages, words twice in one message, tool-only words and unattributed words refuse and write nothing', async () => {
  const { run, log } = await open(LOG)
  const before = log()
  const two = await run('quote', 'x', 'chat', 'grid')
  expect(two.code).toBe(1)
  expect(two.err).toContain('2 messages')
  const within = await run('quote', 'x', 'chat', 'the grid')
  expect(within.err).toContain('2 times in message 2')
  expect((await run('quote', 'x', 'chat', 'seats are billed')).err).toContain('no exact match')
  expect((await run('quote', 'x', 'chat', 'Unique words')).err).toContain('no session')
  expect((await run('quote', 'x', 'chat', 'nope')).err).toContain('no exact match')
  expect((await run('quote', 'nope', 'chat', 'hello')).err).toContain('no card #nope')
  expect(log()).toBe(before)
})

test('the words come as the last argument or with --text, never both, and a bad conversation name is refused', async () => {
  const { run } = await open(LOG)
  const both = await run('quote', 'x', 'chat', 'hello', '--text', 'hello')
  expect(both.code).toBe(2)
  expect(both.err).toContain('not both')
  expect((await run('quote', 'x', 'chat')).code).toBe(2)
  const bad = await run('quote', 'x', '../chat', 'hello')
  expect(bad.code).toBe(1)
  expect(bad.err).toContain('conversation name')
})

test('a plain add of an excerpt and a change of an excerpt are refused', async () => {
  const { run } = await open(LOG)
  expect((await run('add', 'e', '--title', 'E', '--kind', 'excerpt')).err).toContain('only by werk quote')
  await run('quote', 'x', 'chat', 'hello')
  expect((await run('retitle', 'x:ex1', 'other')).err).toContain('is an excerpt')
  expect((await run('say', 'x:ex1', 'seen')).code).toBe(0)
})

test('convos prints the name, session, turn count and last activity', async () => {
  const { run } = await open(LOG)
  const convos = await run('convos')
  expect(convos.out).toBe(`chat  session sess1234  3 turns  last activity ${T}\n`)
})

test('recall resolves a name, a session id and a session prefix, and a grep prints only the matching messages', async () => {
  const { run } = await open(LOG)
  const grep = await run('recall', 'chat', '--grep', 'GRID', '--grep', 'wins')
  expect(grep.code).toBe(0)
  expect(grep.out).toBe(`[2] person ${T} spoken sess1234\nthe grid wins, and the grid is faster.\n`)
  expect((await run('recall', 'sess1234', '--grep', 'hello')).out).toContain('[0] person')
  expect((await run('recall', 'sess12', '--grep', 'hello', '--context', '1')).out).toContain('[1] agent')
  expect((await run('recall', 'chat', '--tools', '--grep', 'billed')).out).toContain('[3] person')
  expect((await run('recall', 'chat', '--grep', 'billed')).out).toBe('no messages\n')
  expect((await run('recall', 'chat', '--tail', '1')).out).toContain('[4]')
  expect((await run('recall', 'nothing')).err).toContain('no conversation matches')
  expect((await run('recall', 'chat', '--tail', '0')).code).toBe(2)
})

test('recall --raw reads the raw transcript of the session from the Claude Code folder, and says when there is none', async () => {
  const { run, dir } = await open(LOG)
  const home = tmpProject('home')
  cleanups.push(home.dispose)
  mkdirSync(join(home.dir, 'projects', 'p'), { recursive: true })
  writeFileSync(
    join(home.dir, 'projects', 'p', 'sess1234.jsonl'),
    `${JSON.stringify({ type: 'user', timestamp: T, message: { content: 'raw words' } })}\n`,
  )
  const raw = await werk(dir, ['recall', 'chat', '--raw'], { CLAUDE_CONFIG_DIR: home.dir })
  expect(raw.out).toBe(`[0] person ${T} spoken\nraw words\n`)
  const none = await werk(dir, ['recall', 'chat', '--raw'], { CLAUDE_CONFIG_DIR: join(home.dir, 'missing') })
  expect(none.err).toContain('no raw transcript')
  expect((await run('recall', 'nothing', '--raw')).code).toBe(1)
})
