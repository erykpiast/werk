import type { Runner } from '@werk/runner-port'

/** Every agent werk starts carries its role in this setting, never in its prompt. */
export const ROLE_ENV = 'WERK_ROLE'

/** One stream of werk events, whatever agent program runs the session. */
export type HarnessEvent =
  /** The agent names its session and, when it can, its slash commands without the slash (#chat-command-source). */
  | { type: 'session'; sessionId: string; commands?: string[] }
  /** A finished text block. Its id is the one its streamed tokens carry, when the agent names one. */
  | { type: 'text'; text: string; id?: string }
  /** A block starts to stream: thinking, a tool call or text. */
  | { type: 'block_start'; id: string; block: 'thinking' | 'tool_use' | 'text' }
  /** One streamed piece of a text block. It is an early form of the finished block with the same id. */
  | { type: 'delta'; id: string; text: string }
  /** The tokens the agent has written so far in the turn. */
  | { type: 'usage'; outputTokens: number }
  | { type: 'tool_call'; id: string; name: string; input: unknown }
  | { type: 'tool_result'; id: string; text: string; error: boolean }
  /** A call the agent's engine cannot settle. The reason is the one the agent program gave, and the rules and folders are its suggestion. */
  | { type: 'ask'; id: string; tool: string; input: unknown; reason?: string; rules?: string[]; directories?: string[] }
  /** The agent's whole list of running background tasks, sent on every change (#chat-background-agents). */
  | { type: 'background'; tasks: unknown[] }
  /** The end of one turn. A session that dies without ending its turn gets an `end` with ok false and `exited` true. */
  | {
      type: 'end'
      ok: boolean
      costUsd: number | null
      durationMs?: number
      error?: string
      exited?: boolean
      /** The context window of each model the turn used, in tokens, by the model's name. */
      windows?: Record<string, number>
    }
  /** The context in use after one model call: the sum of its input, output, cache-read and cache-creation tokens. */
  | { type: 'context'; tokens: number }

/** How hard an agent thinks. */
export type HarnessEffort = 'low' | 'medium' | 'high' | 'xhigh' | 'max'

/** What an adapter can do beyond the required part. A feature works without the ones it lacks. */
export interface HarnessCapabilities {
  /** A new session can continue an earlier one by its session id. */
  resume: boolean
  /** The agent can ask the person before a tool call, and werk can answer. */
  permissionAsks: boolean
  /** Text arrives while the agent writes it, as well as in finished blocks. */
  partialMessages: boolean
  /** The session reports what it cost. */
  cost: boolean
}

export interface StartOptions {
  /** A short fixed word for the job, such as chat. */
  role: string
  cwd: string
  /** The first message of the session. */
  prompt: string
  /** The environment the agent process starts from. Omitted means the adapter's own environment. The role is always added. */
  env?: Record<string, string>
  /** The tools the agent may use. Omitted means the agent's own default. */
  allowedTools?: string[]
  /** A session id to continue, when the adapter can resume. */
  resume?: string
  /** The agent's own permission mode, such as auto. Omitted means the agent's default. */
  permissionMode?: string
  /** Text streams while the agent writes it, when the adapter can. */
  partialMessages?: boolean
  /** Folders the agent may use besides its own, when the adapter can. */
  addDirs?: string[]
  /** The exact model id of the session, when the adapter can pick one. Omitted means the agent's default. */
  model?: string
  /** The exact model id of the advisor that the model consults. Omitted means no advisor. */
  advisor?: string
  effort?: HarnessEffort
  /** Text added after the agent's own system prompt. It never replaces that prompt. */
  appendSystemPrompt?: string
  /** Subagents the agent may use, by name, besides the ones its project defines. */
  agents?: Record<string, SubagentDefinition>
}

/** A subagent that werk hands to an agent: what it is for, the tools it may use, and its prompt. */
export interface SubagentDefinition {
  description: string
  prompt: string
  tools?: string[]
}

/** How an answer goes back to an ask. */
export interface AnswerOptions {
  /** The text of a refusal. A picked answer to a question travels here. */
  message?: string
  /** An allow that also applies the rules and folders the agent suggested, for the rest of the session. */
  always?: boolean
}

export interface HarnessSession {
  /** The events of the session. The stream finishes when the agent process exits. */
  events(): AsyncIterable<HarnessEvent>
  /** Sends a further message to the agent. */
  send(message: string): void
  /** Answers an ask. */
  answer(id: string, allow: boolean, options?: AnswerOptions): void
  /** Asks the agent to stop the turn it works on. The session stays open, and the turn ends with an `end` event. */
  interrupt(): void
  stop(): Promise<void>
}

/** The harness port starts sessions of one agent program. A runner places the process. */
export interface Harness {
  readonly name: string
  readonly capabilities: HarnessCapabilities
  start(options: StartOptions, runner: Runner): Promise<HarnessSession>
}
