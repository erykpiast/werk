import type { Step } from '@werk/fake-agent'

/** Steps of the fake agent that write the output lines of Claude Code, so that a test script reads as a reply. */
const line = (event: Record<string, unknown>): Step => ({ event })
const stream = (event: Record<string, unknown>): Step => line({ type: 'stream_event', event })

export const init: Step = line({ type: 'system', subtype: 'init', session_id: 'e2e-session' })
/** The start of a session that names its slash commands. */
export const initWith = (commands: string[]): Step => line({ type: 'system', subtype: 'init', session_id: 'e2e-session', slash_commands: commands })
export const wait = (ms: number): Step => ({ wait: ms })
export const result = (costUsd = 0.25, durationMs = 1500): Step =>
  line({ type: 'result', subtype: 'success', is_error: false, total_cost_usd: costUsd, duration_ms: durationMs })

/** A text block that streams in two pieces, then finishes. */
export function text(message: string, words: string, pause = 0): Step[] {
  const half = Math.ceil(words.length / 2)
  return [
    stream({ type: 'message_start', message: { id: message } }),
    stream({ type: 'content_block_start', index: 0, content_block: { type: 'text' } }),
    stream({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: words.slice(0, half) } }),
    stream({ type: 'message_delta', usage: { output_tokens: 7 } }),
    ...(pause > 0 ? [wait(pause)] : []),
    stream({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: words.slice(half) } }),
    line({ type: 'assistant', message: { id: message, content: [{ type: 'text', text: words }] } }),
  ]
}

/** A tool call, and its result unless the call is left running. */
export function tool(id: string, name: string, input: Record<string, unknown>, output?: string): Step[] {
  return [
    line({ type: 'assistant', message: { id: `m-${id}`, content: [{ type: 'tool_use', id, name, input }] } }),
    ...(output === undefined
      ? []
      : [line({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: output }] } })]),
  ]
}
