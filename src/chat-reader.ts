/**
 * #chat-history: what the Flow view reads about the conversations, for its list and its
 * read-only panel. Both routes only read. They make no agent, start no child and write no
 * file, unlike /api/chat/history, which makes the agent of the conversation it names.
 *
 * #chat-subagent-logs: the list also holds each subagent of the assistant, and the log route
 * gives its lines. Such a row is named after its conversation and its run, `assistant/<run>`.
 *
 * The routes answer only a request from the computer that runs werk. The server itself listens
 * on every interface, and a whole chat log is more than the pane ever gave out.
 */
import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync, statSync, watch } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import { shownInAssistant, shownTasks } from '../web/assistant-view.js'
import { stripTopic } from '../web/topics.js'
import type { BackgroundTask, ChatMessage, Status } from './agent.ts'
import { type ConvoKind, kindOf } from './convo-kinds.ts'
import { dirFor } from './convo-names.ts'
import { chatPositions, convoTitle, MAIN } from './convos.ts'
import type { Ask } from './permission.ts'
import { paths } from './project.ts'
import { type Run, type SubLine, subagentRuns } from './subagent-runs.ts'

/** How many lines of a log one read gives. */
export const PAGE = 200
const PREVIEW_LIMIT = 160

/** What the reader takes from a conversation that has an agent in the server. */
export type LiveChat = {
  name: string
  home: string | null
  status: Status
  dead: boolean
  background(): BackgroundTask[]
}

export type ChatRow = {
  name: string
  kind: ConvoKind | 'subagent'
  home: string | null
  title: string
  /** Messages of the person. */
  turns: number
  lines: number
  lastAt: string | null
  /** The first line of the latest reply or call. */
  preview: string
  status: Status['state']
  dead: boolean
  /** Background tasks that still run. */
  background: number
  /** The question that waits for the person, or nothing. */
  asking?: string
  /** On a subagent's row only. `of` is its conversation, `parent` the row of the subagent
   *  that started it, and `noLog` why it has no line. */
  sub?: { of: string; running: boolean; topic?: Run['topic']; parent?: string; parentTitle?: string; noLog?: string }
}

/** The assistant's conversation, and each one a clear of it left behind, shows as the chat
 *  pane shows the assistant: no line of a subagent and no tool result (#chat-assistant). */
const isAssistantLog = (name: string) => /^assistant(-\d+)?$/.test(name)

/** A name is one folder under conversations. It must not name a path. */
const isName = (name: string) => /^[^./\\\0][^/\\\0]*$/.test(name)

const chatPathOf = (name: string) => join(dirFor(name), 'chat.jsonl')

const onDisk = (name: string) => existsSync(chatPathOf(name)) || existsSync(join(dirFor(name), 'session'))

/** The lines of a conversation that the pane would show, each with its place in the log. */
function shownLines(name: string): Array<{ pos: number; m: ChatMessage }> {
  const out: Array<{ pos: number; m: ChatMessage }> = []
  for (const { pos, m } of chatPositions(chatPathOf(name))) {
    if (m && (!isAssistantLog(name) || shownInAssistant(m))) out.push({ pos, m })
  }
  return out
}

type Summary = { turns: number; lines: number; lastAt: string | null; preview: string; home: string | null; firstPrompt?: string }

/** Keyed by the log's path. The list is read often, and most logs never change again. */
const summaries = new Map<string, { stamp: string; summary: Summary }>()

function firstLine(text: string): string {
  const line =
    stripTopic(text)
      .split('\n')
      .find((l) => l.trim())
      ?.trim() ?? ''
  return line.length > PREVIEW_LIMIT ? `${line.slice(0, PREVIEW_LIMIT - 1)}…` : line
}

function summaryOf(name: string): Summary {
  const path = chatPathOf(name)
  const st = existsSync(path) ? statSync(path) : null
  const stamp = st ? `${st.size}:${st.mtimeMs}` : ''
  const hit = summaries.get(path)
  if (hit?.stamp === stamp) return hit.summary
  const lines = shownLines(name).map((l) => l.m)
  const said = lines.filter((m) => m.from === 'you')
  const notice = lines.find((m) => m.forkOf || m.emptyStart)
  const reply = lines.findLast((m) => m.from === 'agent' || m.from === 'tool')
  const summary: Summary = {
    turns: said.length,
    lines: lines.length,
    lastAt: lines.at(-1)?.at ?? null,
    preview: reply ? firstLine(reply.text ?? '') : '',
    // The same order as convos.ts: the notice of a fork, then the first message's card.
    home: notice?.card ?? said.find((m) => m.card)?.card ?? null,
    firstPrompt: said.find((m) => m.text?.trim())?.text,
  }
  summaries.set(path, { stamp, summary })
  return summary
}

function sessionIdOf(name: string): string | null {
  const path = join(dirFor(name), 'session')
  return existsSync(path) ? readFileSync(path, 'utf8').trim() || null : null
}

function diskNames(): string[] {
  const under = existsSync(paths.convos) ? readdirSync(paths.convos).filter((n) => n !== MAIN && isName(n)) : []
  return [MAIN, ...under].filter(onDisk)
}

function rowOf(name: string, live: LiveChat | undefined, ask: Ask | undefined): ChatRow {
  const s = summaryOf(name)
  const tasks = live?.background() ?? []
  return {
    name,
    kind: kindOf(name),
    home: live ? live.home : s.home,
    title: convoTitle({ chatPath: chatPathOf(name), sessionId: sessionIdOf(name) }, undefined, () => s.firstPrompt),
    turns: s.turns,
    lines: s.lines,
    lastAt: s.lastAt,
    preview: s.preview,
    status: live?.status.state ?? 'idle',
    dead: live?.dead ?? false,
    background: (isAssistantLog(name) ? shownTasks(tasks) : tasks).length,
    ...(ask ? { asking: firstLine(ask.label) } : {}),
  }
}

/** A log that only grows, parsed once: a later read takes the new lines alone. A file that
 *  took the place of another is read from its start. */
const tails = new Map<string, { ino: number; size: number; items: unknown[] }>()

function appended<T>(path: string): T[] {
  if (!existsSync(path)) return []
  const st = statSync(path)
  let tail = tails.get(path)
  if (!tail || tail.ino !== st.ino || st.size < tail.size) {
    tail = { ino: st.ino, size: 0, items: [] }
    tails.set(path, tail)
  }
  if (st.size === tail.size) return tail.items as T[]
  const bytes = Buffer.alloc(st.size - tail.size)
  const fd = openSync(path, 'r')
  try {
    readSync(fd, bytes, 0, bytes.length, tail.size)
  } finally {
    closeSync(fd)
  }
  // A line that is still being written stays for the next read.
  const end = bytes.lastIndexOf(10)
  if (end < 0) return tail.items as T[]
  for (const line of bytes.subarray(0, end).toString('utf8').split('\n')) {
    try {
      if (line) tail.items.push(JSON.parse(line))
    } catch {
      // A line cut by a crash is no line of the log.
    }
  }
  tail.size += end + 1
  return tail.items as T[]
}

const recordsOf = (name: string) => appended<SubLine>(join(dirFor(name), 'subagents.jsonl'))

/** When werk kept its first line of a subagent, in the assistant's log or a cleared one. */
function recordsSince(names: string[]): string | null {
  return names.reduce<string | null>((first, n) => {
    const at = recordsOf(n)[0]?.at
    return at && (!first || at < first) ? at : first
  }, null)
}

function runsOf(name: string, live: LiveChat | undefined, since: string | null): Run[] {
  return subagentRuns({
    chat: appended<ChatMessage>(chatPathOf(name)),
    records: recordsOf(name),
    running: (live?.background() ?? []).filter((t) => t.type === 'local_agent').map((t) => t.description),
    recordsSince: since,
  })
}

function subagentRows(of: ChatRow, runs: Run[]): ChatRow[] {
  const titles = new Map(runs.map((r) => [r.id, stripTopic(r.description)]))
  return runs.map((run) => {
    const last = run.running ? run.lines.findLast((l) => l.from === 'agent' || l.from === 'tool') : undefined
    return {
      name: `${of.name}/${run.id}`,
      kind: 'subagent',
      home: of.home,
      title: titles.get(run.id)!,
      turns: 0,
      lines: run.lines.length,
      lastAt: run.lastAt,
      preview: last ? firstLine(last.text) : '',
      status: 'idle',
      dead: false,
      background: 0,
      sub: {
        of: of.name,
        running: run.running,
        ...(run.topic ? { topic: run.topic } : {}),
        ...(run.parent ? { parent: `${of.name}/${run.parent}`, parentTitle: titles.get(run.parent) } : {}),
        ...(run.noLog ? { noLog: run.noLog } : {}),
      },
    }
  })
}

/** Every conversation: the live ones, and the ones only on disk. */
export function listChats(live: LiveChat[], asks: Ask[]): ChatRow[] {
  const agents = new Map(live.map((a) => [a.name, a]))
  const waiting = new Map(asks.map((a) => [a.convo, a]))
  const names = new Set([...agents.keys(), ...diskNames()])
  const assistants = [...names].filter(isAssistantLog)
  const since = recordsSince(assistants)
  return [...names].flatMap((name) => {
    const row = rowOf(name, agents.get(name), waiting.get(name))
    return isAssistantLog(name) ? [row, ...subagentRows(row, runsOf(name, agents.get(name), since))] : [row]
  })
}

/** The last PAGE lines of a subagent's run before the position `before`, or each line from the
 *  position `after` on. `next` is where the next line goes. Nothing for an unknown run. */
export function subagentPage(name: string, id: string, live: LiveChat[], before?: number, after?: number) {
  const agents = new Map(live.map((a) => [a.name, a]))
  const since = recordsSince([...new Set([...agents.keys(), ...diskNames()])].filter(isAssistantLog))
  const run = runsOf(name, agents.get(name), since).find((r) => r.id === id)
  if (!run) return undefined
  const end = Math.min(before ?? run.lines.length, run.lines.length)
  const start = after ?? Math.max(0, end - PAGE)
  return {
    name: `${name}/${id}`,
    messages: run.lines.slice(start, end).map(({ parent: _, name: __, ...m }, i) => ({ ...m, id: `${id}:${start + i}` })),
    start,
    more: start > 0,
    lines: run.lines.length,
    turns: 0,
    next: end,
  }
}

/** The projects whose logs of subagents are watched. A hot reload keeps the set, so it does
 *  not watch twice. */
const kept = globalThis as { __werkSubagentWatch?: WeakSet<object> }
kept.__werkSubagentWatch ??= new WeakSet()
const watched = kept.__werkSubagentWatch

/** A line of a subagent makes no event of its chat, so the file says when one came. The watch
 *  starts with the first read of the list, and one signal serves a run of writes. */
function watchSubagents(project: object, changed: () => void) {
  if (watched.has(project) || !existsSync(paths.convos)) return
  watched.add(project)
  let timer: NodeJS.Timeout | undefined
  watch(paths.convos, { recursive: true }, (_, file) => {
    if (timer || !String(file).endsWith('subagents.jsonl')) return
    timer = setTimeout(() => {
      timer = undefined
      changed()
    }, 500)
    timer.unref()
  }).unref()
}

/** The last PAGE shown lines before the log position `before`, or of the whole log. */
export function chatPage(name: string, before = Number.POSITIVE_INFINITY) {
  const all = shownLines(name)
  const upto = all.filter((l) => l.pos < before)
  const page = upto.slice(-PAGE)
  return {
    name,
    messages: page.map((l) => l.m),
    start: page[0]?.pos ?? 0,
    more: upto.length > page.length,
    lines: all.length,
    turns: all.filter((l) => l.m.from === 'you').length,
  }
}

/** A loopback address, asked for by a loopback name. The name refuses a page of another site
 *  that points its own name at this computer. */
export function fromThisMachine(req: { socket: { remoteAddress?: string }; headers: { host?: string } }): boolean {
  const from = req.socket.remoteAddress ?? ''
  const local = from === '::1' || /^(::ffff:)?127\./.test(from)
  const host = (req.headers.host ?? '').replace(/:\d+$/, '')
  return local && ['localhost', '127.0.0.1', '[::1]'].includes(host)
}

/** `GET /api/chats` and `GET /api/chats/log?convo=&before=&after=`. False for any other
 *  request. `push` tells the open pages that a subagent wrote. */
export function chatReaderRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  live: { list(): LiveChat[]; asks: { open(): Ask[] } },
  push?: (event: string, data: unknown) => void,
): boolean {
  if (req.method !== 'GET' || (url.pathname !== '/api/chats' && url.pathname !== '/api/chats/log')) return false
  const answer = (status: number, body: unknown) => {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
    res.end(JSON.stringify(body))
  }
  if (!fromThisMachine(req)) {
    answer(403, { error: 'the chat history answers only on the computer that runs werk' })
    return true
  }
  if (url.pathname === '/api/chats') {
    if (push) watchSubagents(live, () => push('subagents', 1))
    answer(200, { chats: listChats(live.list(), live.asks.open()) })
    return true
  }
  const asked = url.searchParams.get('convo') ?? ''
  const [name = '', ...rest] = asked.split('/')
  const run = rest.length ? rest.join('/') : undefined
  const position = (key: string) => {
    const value = url.searchParams.get(key)
    return value === null ? undefined : /^\d{1,9}$/.test(value) ? Number(value) : null
  }
  const before = position('before')
  const after = position('after')
  if (before === null || after === null) answer(400, { error: `${before === null ? 'before' : 'after'} is a line position` })
  else if (!isName(name) || !(onDisk(name) || live.list().some((a) => a.name === name)))
    answer(404, { error: `no conversation named "${asked}"` })
  else if (run === undefined) answer(200, chatPage(name, before))
  else {
    const page = isAssistantLog(name) ? subagentPage(name, run, live.list(), before, after) : undefined
    if (page) answer(200, page)
    else answer(404, { error: `no subagent run named "${asked}"` })
  }
  return true
}
