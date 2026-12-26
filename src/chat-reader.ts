/**
 * #chat-history: what the Flow view reads about the conversations, for its list and its
 * read-only panel. Both routes only read. They make no agent, start no child and write no
 * file, unlike /api/chat/history, which makes the agent of the conversation it names.
 *
 * The routes answer only a request from the computer that runs werk. The server itself listens
 * on every interface, and a whole chat log is more than the pane ever gave out.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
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
  kind: ConvoKind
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

/** Every conversation: the live ones, and the ones only on disk. */
export function listChats(live: LiveChat[], asks: Ask[]): ChatRow[] {
  const agents = new Map(live.map((a) => [a.name, a]))
  const waiting = new Map(asks.map((a) => [a.convo, a]))
  const names = new Set([...agents.keys(), ...diskNames()])
  return [...names].map((name) => rowOf(name, agents.get(name), waiting.get(name)))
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

/** `GET /api/chats` and `GET /api/chats/log?convo=&before=`. False for any other request. */
export function chatReaderRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  live: { list(): LiveChat[]; asks: { open(): Ask[] } },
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
    answer(200, { chats: listChats(live.list(), live.asks.open()) })
    return true
  }
  const name = url.searchParams.get('convo') ?? ''
  const before = url.searchParams.get('before')
  if (before !== null && !/^\d{1,9}$/.test(before)) answer(400, { error: 'before is a line position' })
  else if (!isName(name) || !(onDisk(name) || live.list().some((a) => a.name === name)))
    answer(404, { error: `no conversation named "${name}"` })
  else answer(200, chatPage(name, before === null ? undefined : Number(before)))
  return true
}
