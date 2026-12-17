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
}

export type AgentState = 'thinking' | 'running a tool' | 'writing'

/** The three kinds of live update, and the end of a turn (#chat-stream). Each names its conversation. */
export type ChatUpdate =
  /** A finished block. The chat log keeps it. */
  | { type: 'chat.block'; conversation: string; id: string; kind: Exclude<ChatKind, 'unreadable'>; text: string }
  /** A streamed token. It shares the id of the finished block it belongs to, and it is never kept. */
  | { type: 'chat.token'; conversation: string; id: string; text: string }
  | { type: 'chat.status'; conversation: string; state: AgentState; seconds: number; tokens: number }
  | { type: 'chat.turn_end'; conversation: string; ok: boolean; durationMs: number; costUsd: number | null; error?: string }
