import type { HarnessEvent } from '@werk/harness-port'
import type { AgentState, ChatKind, ChatLine, ChatUpdate } from './types.ts'

export interface TurnState {
  /** When the turn started, in milliseconds, or null between turns. */
  startedAt: number | null
  state: AgentState
  /** The tokens written so far in the turn. */
  tokens: number
  /** The last count the agent gave for the message that streams now. */
  lastUsage: number
  /** The finished blocks that came with no id of their own. */
  anonymous: number
}

export const idleTurn = (): TurnState => ({ startedAt: null, state: 'thinking', tokens: 0, lastUsage: 0, anonymous: 0 })

export const startTurn = (now: number): TurnState => ({ ...idleTurn(), startedAt: now })

export interface Reduction {
  state: TurnState
  updates: ChatUpdate[]
  /** The lines for the chat log, without a session: the writer adds it. */
  lines: Omit<ChatLine, 'session'>[]
}

const BLOCK_STATE = { thinking: 'thinking', tool_use: 'running a tool', text: 'writing' } as const

/** Turns one event of the agent into the live updates and the chat log lines it gives. Only finished blocks make lines. */
export function reduce(state: TurnState, event: HarnessEvent, conversation: string, turn: string, now: number, at: string): Reduction {
  const seconds = state.startedAt === null ? 0 : Math.round((now - state.startedAt) / 1000)
  const status = (next: TurnState): ChatUpdate => ({ type: 'chat.status', conversation, turn, state: next.state, seconds, tokens: next.tokens })
  const block = (id: string, kind: Exclude<ChatKind, 'unreadable' | 'tooling'>, text: string, next: TurnState): Reduction => ({
    state: next,
    updates: [{ type: 'chat.block', conversation, turn, id, kind, text }],
    lines: [{ speaker: 'agent', at, kind, text, turn }],
  })

  switch (event.type) {
    case 'block_start': {
      const next = { ...state, state: BLOCK_STATE[event.block] }
      return { state: next, updates: [status(next)], lines: [] }
    }
    case 'delta':
      return { state, updates: [{ type: 'chat.token', conversation, turn, id: event.id, text: event.text }], lines: [] }
    case 'usage': {
      // The count restarts with each message, so a lower count starts a new one.
      const added = event.outputTokens >= state.lastUsage ? event.outputTokens - state.lastUsage : event.outputTokens
      const next = { ...state, tokens: state.tokens + added, lastUsage: event.outputTokens }
      return { state: next, updates: [status(next)], lines: [] }
    }
    case 'text': {
      const anonymous = event.id === undefined ? state.anonymous + 1 : state.anonymous
      return block(event.id ?? `block-${anonymous}`, 'spoken', event.text, { ...state, anonymous })
    }
    case 'tool_call': {
      const next: TurnState = { ...state, state: 'running a tool' }
      const made = block(event.id, 'tool_call', `${event.name} ${JSON.stringify(event.input)}`, next)
      return { ...made, updates: [...made.updates, status(next)] }
    }
    case 'tool_result':
      return block(`${event.id}:result`, 'tool_result', event.text, state)
    case 'end': {
      const durationMs = event.durationMs ?? (state.startedAt === null ? 0 : now - state.startedAt)
      const update: ChatUpdate = { type: 'chat.turn_end', conversation, turn, ok: event.ok, durationMs, costUsd: event.costUsd }
      if (event.error !== undefined) update.error = event.error
      return { state: idleTurn(), updates: [update], lines: [] }
    }
    default:
      return { state, updates: [], lines: [] }
  }
}
