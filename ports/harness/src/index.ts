import type { Runner } from '@werk/runner-port'

/** Every agent werk starts carries its role in this setting, never in its prompt. */
export const ROLE_ENV = 'WERK_ROLE'

/** One stream of werk events, whatever agent program runs the session. */
export type HarnessEvent =
  | { type: 'session'; sessionId: string }
  | { type: 'text'; text: string }
  | { type: 'tool_call'; id: string; name: string; input: unknown }
  | { type: 'tool_result'; id: string; text: string; error: boolean }
  | { type: 'ask'; id: string; tool: string; input: unknown }
  /** The end of one turn. A session that dies without ending its turn gets an `end` with ok false. */
  | { type: 'end'; ok: boolean; costUsd: number | null; error?: string }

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
}

export interface HarnessSession {
  /** The events of the session. The stream finishes when the agent process exits. */
  events(): AsyncIterable<HarnessEvent>
  /** Sends a further message to the agent. */
  send(message: string): void
  /** Answers an ask. */
  answer(id: string, allow: boolean): void
  stop(): Promise<void>
}

/** The harness port starts sessions of one agent program. A runner places the process. */
export interface Harness {
  readonly name: string
  readonly capabilities: HarnessCapabilities
  start(options: StartOptions, runner: Runner): Promise<HarnessSession>
}
