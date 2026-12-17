import type { AgentState, ChatLine, ChatUpdate, OpenTurn } from '@werk/wire'
import { nextReplies } from './chat-next.ts'
import { parseCallText, type ToolCall } from './chat-tools.ts'

export interface SentImage {
  token: string
  name: string
}

const IMAGE_LINE = /^(\[Image #\d+\]) is the image at (.+)$/

/** A part of a reply: a text block, or a run of tool calls that nothing but tool calls separates (#chat-tool-collapse). */
export type Block =
  /** `done` is false while the block streams. The finished block replaces its streamed form under the same id (#chat-stream). */
  { type: 'text'; id: string; text: string; done: boolean; stored: boolean } | { type: 'tools'; id: string; calls: ToolCall[]; stored: boolean }

export interface TurnEnd {
  ok: boolean
  /** Null for a turn that the stored log shows as over, because the log keeps no duration. */
  durationMs: number | null
  costUsd: number | null
  error?: string
}

/** One message of the person and the whole reply to it (#chat-turns). */
export interface ThreadTurn {
  turn: string
  /** Null for a turn that the agent opened on its own. */
  message: string | null
  /** The images that the message carries, each under its token (#chat-images). */
  images: SentImage[]
  /** The message has left the page and the server has not answered yet. */
  sending: boolean
  /** The agent works on this turn now, or did. */
  started: boolean
  blocks: Block[]
  /** The agent's state, the tokens so far, and when the turn started in milliseconds. */
  status: { state: AgentState; startedAt: number; tokens: number } | null
  end: TurnEnd | null
}

export interface Thread {
  /** Whether the conversation was read from the server at least once. */
  loaded: boolean
  turns: ThreadTurn[]
}

export const emptyThread = (): Thread => ({ loaded: false, turns: [] })

export type ThreadAction =
  | { type: 'loaded'; messages: ChatLine[]; open: OpenTurn[]; now: number }
  /** The person sent a message: it shows at once. */
  | { type: 'sent'; turn: string; text: string; images?: SentImage[] }
  | { type: 'accepted'; turn: string }
  /** The server did not take the message: it leaves the thread. */
  | { type: 'refused'; turn: string }
  /** A live update. A replayed one came in while the conversation was loading, so it may repeat what the read holds. */
  | { type: 'update'; update: ChatUpdate; now: number; replay?: boolean }

const newTurn = (turn: string, message: string | null): ThreadTurn => ({
  turn,
  message,
  images: [],
  sending: false,
  started: false,
  blocks: [],
  status: null,
  end: null,
})

const callKey = (call: ToolCall) => `${call.name} ${JSON.stringify(call.input)}`

/** Adds a finished block to a turn's blocks. Consecutive tool calls join one run. */
function addBlock(
  blocks: Block[],
  kind: 'spoken' | 'tool_call' | 'tool_result',
  id: string,
  text: string,
  stored: boolean,
  replay: boolean,
  now: number | undefined,
): Block[] {
  if (kind === 'spoken') {
    const at = blocks.findIndex((block) => block.type === 'text' && block.id === id)
    if (at >= 0) return blocks.map((block, i) => (i === at ? { type: 'text', id, text, done: true, stored: block.stored } : block))
    if (replay && blocks.some((block) => block.type === 'text' && block.stored && block.done && block.text === text)) return blocks
    return [...blocks, { type: 'text', id, text, done: true, stored }]
  }
  if (kind === 'tool_call') {
    const { name, input } = parseCallText(text)
    const call: ToolCall = { id, name, input, ...(now === undefined ? {} : { startedAt: now }) }
    if (
      replay &&
      blocks.some(
        (block) => block.type === 'tools' && block.calls.some((other) => other.id !== id && callKey(other) === callKey(call) && block.stored),
      )
    )
      return blocks
    const last = blocks.at(-1)
    if (last?.type === 'tools') return [...blocks.slice(0, -1), { ...last, calls: [...last.calls, call] }]
    return [...blocks, { type: 'tools', id, calls: [call], stored }]
  }
  // A result belongs to the call that named it. A replayed or stored one that names no call fills the oldest call with no result.
  const callId = id.endsWith(':result') ? id.slice(0, -':result'.length) : id
  const matched = blocks.some((block) => block.type === 'tools' && block.calls.some((call) => call.id === callId))
  if (!matched && !replay && !stored) return blocks
  const fill = (call: ToolCall, hit: boolean): ToolCall => (hit ? { ...call, output: text, ...(now === undefined ? {} : { endedAt: now }) } : call)
  let filled = false
  return blocks.map((block) => {
    if (block.type !== 'tools') return block
    return {
      ...block,
      calls: block.calls.map((call) => {
        if (matched) return fill(call, call.id === callId)
        if (!filled && call.output === undefined) {
          filled = true
          return fill(call, true)
        }
        return call
      }),
    }
  })
}

/** The images that a person's tooling line names, from its lines that map a token to a path. The stored name is the last part of the path. */
function imagesOf(text: string): SentImage[] {
  return text.split('\n').flatMap((line) => {
    const found = IMAGE_LINE.exec(line)
    const name = found?.[2]?.split('/').at(-1)
    return found?.[1] && name ? [{ token: found[1], name }] : []
  })
}

/** The thread as the stored log shows it. A turn that the server holds open is not over, and every other turn is. */
function fromLog(messages: ChatLine[], open: OpenTurn[]): ThreadTurn[] {
  const turns: ThreadTurn[] = []
  // A turn's parts can land after the next message in the log, so a named line joins the turn of its name wherever that turn is.
  const byName = new Map<string, ThreadTurn>()
  let current: ThreadTurn | undefined
  let lineNo = 0
  const turnNamed = (name: string): ThreadTurn => {
    let turn = byName.get(name)
    if (turn === undefined) {
      turn = newTurn(name, null)
      turns.push(turn)
      byName.set(name, turn)
    }
    return turn
  }
  for (const line of messages) {
    if (line.kind === 'tooling') {
      // The lines that tell the agent where each image is also tell the page which stored image sits under which number.
      const images = line.speaker === 'person' && line.turn !== undefined ? imagesOf(line.text) : []
      if (images.length > 0) turnNamed(line.turn as string).images.push(...images)
      continue
    }
    let turn = line.turn === undefined ? undefined : byName.get(line.turn)
    // A line with no name belongs to the turn before it, and a message of the person starts a new one.
    if (turn === undefined && line.turn === undefined && line.speaker !== 'person') turn = current
    if (turn === undefined) {
      turn = newTurn(line.turn ?? `earlier-${turns.length}`, null)
      turns.push(turn)
      if (line.turn !== undefined) byName.set(line.turn, turn)
    }
    current = turn
    lineNo++
    if (line.speaker === 'person') {
      if (line.kind === 'spoken') turn.message = turn.message === null ? line.text : `${turn.message}\n${line.text}`
    } else if (line.kind === 'spoken' || line.kind === 'tool_call' || line.kind === 'tool_result') {
      turn.blocks = addBlock(turn.blocks, line.kind, `h${lineNo}`, line.text, true, false, undefined)
    }
  }
  for (const turn of turns) {
    const held = open.find((o) => o.turn === turn.turn)
    turn.started = held ? held.started : true
    turn.end = held ? null : { ok: true, durationMs: null, costUsd: null }
  }
  // A turn that the server holds open and the log does not show yet is a message that waits.
  for (const held of open) if (!turns.some((turn) => turn.turn === held.turn)) turns.push({ ...newTurn(held.turn, null), started: held.started })
  return turns
}

/** The turn of a name, made when no message of this page names it: the agent opened a turn on its own (#chat-turns). */
function withTurn(thread: Thread, name: string, change: (turn: ThreadTurn) => ThreadTurn): Thread {
  const known = thread.turns.some((turn) => turn.turn === name)
  const turns = known ? thread.turns : [...thread.turns, newTurn(name, null)]
  return { ...thread, turns: turns.map((turn) => (turn.turn === name ? change(turn) : turn)) }
}

/** The thread after an action. A pure function of the thread, so the pane is a drawing of it. */
export function reduceThread(thread: Thread, action: ThreadAction): Thread {
  switch (action.type) {
    case 'loaded': {
      const waiting = thread.turns.filter((turn) => turn.sending)
      return {
        loaded: true,
        turns: [...fromLog(action.messages, action.open).filter((turn) => !waiting.some((w) => w.turn === turn.turn)), ...waiting],
      }
    }
    case 'sent':
      return { ...thread, turns: [...thread.turns, { ...newTurn(action.turn, action.text), images: action.images ?? [], sending: true }] }
    case 'accepted':
      return { ...thread, turns: thread.turns.map((turn) => (turn.turn === action.turn ? { ...turn, sending: false } : turn)) }
    case 'refused':
      return { ...thread, turns: thread.turns.filter((turn) => turn.turn !== action.turn) }
    case 'update': {
      const { update, now } = action
      switch (update.type) {
        case 'chat.turn_start':
          return withTurn(thread, update.turn, (turn) => ({ ...turn, started: true, status: { state: 'thinking', startedAt: now, tokens: 0 } }))
        case 'chat.status':
          return withTurn(thread, update.turn, (turn) => ({
            ...turn,
            started: true,
            status: { state: update.state, startedAt: now - update.seconds * 1000, tokens: update.tokens },
          }))
        case 'chat.token':
          return withTurn(thread, update.turn, (turn) => {
            const at = turn.blocks.findIndex((block) => block.type === 'text' && block.id === update.id)
            if (at < 0) return { ...turn, blocks: [...turn.blocks, { type: 'text', id: update.id, text: update.text, done: false, stored: false }] }
            return {
              ...turn,
              blocks: turn.blocks.map((block, i) =>
                i === at && block.type === 'text' && !block.done ? { ...block, text: block.text + update.text } : block,
              ),
            }
          })
        case 'chat.block': {
          const kind = update.kind
          if (kind === 'tooling') return thread
          return withTurn(thread, update.turn, (turn) => ({
            ...turn,
            started: true,
            blocks: addBlock(turn.blocks, kind, update.id, update.text, false, action.replay === true, now),
          }))
        }
        case 'chat.turn_end':
          return withTurn(thread, update.turn, (turn) => ({
            ...turn,
            started: true,
            end: {
              ok: update.ok,
              durationMs: update.durationMs,
              costUsd: update.costUsd,
              ...(update.error === undefined ? {} : { error: update.error }),
            },
          }))
        // A clear empties the shown chat on every page (#chat-context-pie). A clear is refused while a turn is open, so no turn is lost with it.
        case 'chat.cleared':
          return { loaded: thread.loaded, turns: [] }
        default:
          return thread
      }
    }
  }
}

/** Whether a turn is open: a message is sent, and its reply has not ended. A switch, an effort change and a clear wait for it (#chat-model). */
export const turnOpen = (thread: Thread): boolean => thread.turns.some((turn) => turn.end === null)

/** The turn that the agent works on now: started and not over. */
export const runningTurn = (thread: Thread): ThreadTurn | undefined => thread.turns.find((turn) => turn.started && turn.end === null)

/** Whether a turn's message waits for the reply above it: its turn has not started while an earlier turn is not over (#chat-turns). */
export function waitsForReply(thread: Thread, turn: ThreadTurn): boolean {
  if (turn.started || turn.end !== null) return false
  const at = thread.turns.indexOf(turn)
  return thread.turns.slice(0, at).some((earlier) => earlier.end === null)
}

/** The call that runs now: the latest call of a running turn that has no result yet, with the id of its run. */
export function callInProgress(turn: ThreadTurn): ToolCall | undefined {
  if (turn.end !== null) return undefined
  const last = turn.blocks.at(-1)
  const call = last?.type === 'tools' ? last.calls.at(-1) : undefined
  return call && call.output === undefined && call.startedAt !== undefined ? call : undefined
}

/** The seconds of a running turn, from the moment its status anchored. */
export const turnSeconds = (turn: ThreadTurn, now: number): number =>
  turn.status ? Math.max(0, Math.floor((now - turn.status.startedAt) / 1000)) : 0

/** The replies that the newest turn offers as buttons: its last finished message, once the turn ended well. Any later message of the person makes a newer turn, so it removes them (#chat-next-button). */
export function offeredReplies(thread: Thread, turn: ThreadTurn): string[] {
  if (thread.turns.at(-1) !== turn || turn.end === null || !turn.end.ok) return []
  const last = turn.blocks.findLast((block) => block.type === 'text' && block.done)
  return last?.type === 'text' ? nextReplies(last.text) : []
}
