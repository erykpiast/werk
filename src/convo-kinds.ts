/**
 * The kinds of conversation werk runs, and what each kind carries. Pure: a name in, a kind,
 * a role or a prompt file name out.
 *
 * A normal conversation is a tab the person drives turn by turn (#chat-tabs). The assistant
 * is one conversation per project that hands every task to a background subagent
 * (#chat-assistant). The map manager is one conversation per project that takes map change
 * requests from its queue, one at a time (#map-manager). The kind follows from the name, so a
 * clear, a restart or a rebuild from disk keeps it with no record of its own.
 */
import type { AgentRole } from './instructions.ts'

export const ASSISTANT = 'assistant'
export const MAP_MANAGER = 'map-manager'

export type ConvoKind = 'chat' | 'assistant' | 'map-manager'

/** The names no fork or empty start may take, because the name gives the kind. */
export const RESERVED_NAMES: readonly string[] = [ASSISTANT, MAP_MANAGER]

export function kindOf(name: string): ConvoKind {
  if (name === ASSISTANT) return 'assistant'
  if (name === MAP_MANAGER) return 'map-manager'
  return 'chat'
}

/** #how-agent-role: the role every agent of the kind carries in its environment. */
export function roleOf(kind: ConvoKind): AgentRole {
  return kind === 'chat' ? 'chat' : kind
}

/** The prompt file under prompts/ that holds the kind's own system prompt. A normal
 *  conversation has none: it takes the chat agent's built-in prompt. */
export function promptFileOf(kind: ConvoKind): string | undefined {
  return kind === 'chat' ? undefined : `${kind}.md`
}
