import type { AskDecision, OpenAsk } from './ask.ts'
import type { ChatSettings } from './settings.ts'

/** The one conversation of a v0 project (#v0-chat-name). */
export const DEFAULT_CONVERSATION = 'chat'

/** What a line of the chat log is, and so whether it can hold a quote (#chat-log). `unreadable` marks a line that could not be read. */
export type ChatKind = 'spoken' | 'tool_call' | 'tool_result' | 'tooling' | 'unreadable'

export interface ChatLine {
  speaker: 'person' | 'agent'
  /** When the line was written, as an ISO time. */
  at: string
  /** The session of the agent that heard the line. It is empty when the agent exited before it named one. */
  session: string
  kind: ChatKind
  text: string
  /** The turn the line belongs to. Lines written before turns had names carry none. */
  turn?: string
}

export type AgentState = 'thinking' | 'running a tool' | 'writing'

/** The kinds of live update. Each names its conversation, and each part of a reply names its turn (#chat-turns, #chat-stream). */
export type ChatUpdate =
  /** A turn starts: its message goes to the agent now. */
  | { type: 'chat.turn_start'; conversation: string; turn: string }
  /** A finished block. The chat log keeps it. */
  | { type: 'chat.block'; conversation: string; turn: string; id: string; kind: Exclude<ChatKind, 'unreadable'>; text: string }
  /** A streamed token. It shares the id of the finished block it belongs to, and it is never kept. */
  | { type: 'chat.token'; conversation: string; turn: string; id: string; text: string }
  | { type: 'chat.status'; conversation: string; turn: string; state: AgentState; seconds: number; tokens: number }
  | { type: 'chat.turn_end'; conversation: string; turn: string; ok: boolean; durationMs: number; costUsd: number | null; error?: string }
  /** A question that waits for the person (#chat-approval). */
  | { type: 'chat.ask'; conversation: string; ask: OpenAsk }
  /** A question closed: answered by a page, or gone with its agent. Every page removes it. */
  | { type: 'chat.ask_closed'; conversation: string; id: string; decision: AskDecision | 'expired' }
  /** The conversation is dead with the whole error output of its agent, or alive again when the error is null (#chat-dead-agent). */
  /** The count of the agent's running background tasks: the length of the last list it sent (#chat-background-agents). */
  | { type: 'chat.background'; conversation: string; count: number }
  | { type: 'chat.dead'; conversation: string; error: string | null }
  /** The settings of a conversation changed: a model switch, an effort change, a clear, or a new context fill (#chat-model, #chat-context-pie). */
  | { type: 'chat.settings'; conversation: string; settings: ChatSettings }
  /** The conversation was cleared: every page empties its chat (#chat-context-pie). */
  | { type: 'chat.cleared'; conversation: string }

/** A turn the server holds: sent, and not yet ended. */
export interface OpenTurn {
  turn: string
  /** Whether the agent works on it now. Only the oldest open turn has started. */
  started: boolean
}
