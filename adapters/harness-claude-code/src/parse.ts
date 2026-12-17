import type { HarnessEvent, StartOptions } from '@werk/harness-port'

/** Splits received text into complete lines and the unfinished rest. */
export function splitLines(pending: string, chunk: string): { lines: string[]; rest: string } {
  const parts = (pending + chunk).split('\n')
  const rest = parts.pop() ?? ''
  return { lines: parts.filter((line) => line !== ''), rest }
}

/** Reads a value by a path of keys, and gives undefined where the path breaks. */
function at(value: unknown, ...path: string[]): unknown {
  let current = value
  for (const key of path) {
    if (current === null || typeof current !== 'object') return undefined
    current = (current as Record<string, unknown>)[key]
  }
  return current
}

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

function textOf(content: unknown): string {
  if (typeof content === 'string') return content
  return list(content)
    .map((part) => {
      const text = at(part, 'text')
      return typeof text === 'string' ? text : ''
    })
    .join('')
}

/** What a parser remembers between lines: the message that streams now, and how many blocks of each message are finished. */
export interface ParseContext {
  messageId: string | undefined
  finished: Map<string, number>
}

export const newParseContext = (): ParseContext => ({ messageId: undefined, finished: new Map() })

/** The streamed block types that werk tells apart. */
const BLOCKS = { thinking: 'thinking', tool_use: 'tool_use', text: 'text' } as const

function streamEvents(event: unknown, ctx: ParseContext): HarnessEvent[] {
  switch (at(event, 'type')) {
    case 'message_start': {
      const id = at(event, 'message', 'id')
      ctx.messageId = typeof id === 'string' ? id : undefined
      return []
    }
    case 'content_block_start': {
      const block = at(event, 'content_block', 'type')
      const index = at(event, 'index')
      if (typeof block !== 'string' || !(block in BLOCKS) || typeof index !== 'number') return []
      return [{ type: 'block_start', id: `${ctx.messageId ?? 'stream'}:${index}`, block: BLOCKS[block as keyof typeof BLOCKS] }]
    }
    case 'content_block_delta': {
      const text = at(event, 'delta', 'text')
      const index = at(event, 'index')
      if (at(event, 'delta', 'type') !== 'text_delta' || typeof text !== 'string' || typeof index !== 'number') return []
      return [{ type: 'delta', id: `${ctx.messageId ?? 'stream'}:${index}`, text }]
    }
    case 'message_delta': {
      const tokens = at(event, 'usage', 'output_tokens')
      return typeof tokens === 'number' ? [{ type: 'usage', outputTokens: tokens }] : []
    }
    default:
      return []
  }
}

/** Turns one line of Claude Code's streaming JSON output into werk events. A line it does not know gives none. */
export function parseLine(line: string, ctx: ParseContext = newParseContext()): HarnessEvent[] {
  let data: unknown
  try {
    data = JSON.parse(line)
  } catch {
    return []
  }

  switch (at(data, 'type')) {
    case 'system': {
      const sessionId = at(data, 'session_id')
      return at(data, 'subtype') === 'init' && typeof sessionId === 'string' ? [{ type: 'session', sessionId }] : []
    }
    case 'stream_event':
      return streamEvents(at(data, 'event'), ctx)
    case 'assistant': {
      const events: HarnessEvent[] = []
      const messageId = at(data, 'message', 'id')
      for (const block of list(at(data, 'message', 'content'))) {
        // Claude Code writes one finished block at a time, so a block's place is the count of finished blocks of its message.
        const place = typeof messageId === 'string' ? (ctx.finished.get(messageId) ?? 0) : 0
        if (typeof messageId === 'string') ctx.finished.set(messageId, place + 1)
        const text = at(block, 'text')
        if (at(block, 'type') === 'text' && typeof text === 'string') {
          events.push(typeof messageId === 'string' ? { type: 'text', text, id: `${messageId}:${place}` } : { type: 'text', text })
        } else if (at(block, 'type') === 'tool_use')
          events.push({ type: 'tool_call', id: String(at(block, 'id')), name: String(at(block, 'name')), input: at(block, 'input') ?? {} })
      }
      return events
    }
    case 'user': {
      const events: HarnessEvent[] = []
      for (const block of list(at(data, 'message', 'content'))) {
        if (at(block, 'type') === 'tool_result') {
          events.push({
            type: 'tool_result',
            id: String(at(block, 'tool_use_id')),
            text: textOf(at(block, 'content')),
            error: at(block, 'is_error') === true,
          })
        }
      }
      return events
    }
    case 'control_request':
      return at(data, 'request', 'subtype') === 'can_use_tool'
        ? [
            {
              type: 'ask',
              id: String(at(data, 'request_id')),
              tool: String(at(data, 'request', 'tool_name')),
              input: at(data, 'request', 'input') ?? {},
            },
          ]
        : []
    case 'result': {
      const ok = at(data, 'is_error') !== true && at(data, 'subtype') === 'success'
      const cost = at(data, 'total_cost_usd')
      const costUsd = typeof cost === 'number' ? cost : null
      const duration = at(data, 'duration_ms')
      const timing = typeof duration === 'number' ? { durationMs: duration } : {}
      if (ok) return [{ type: 'end', ok, costUsd, ...timing }]
      return [{ type: 'end', ok, costUsd, ...timing, error: String(at(data, 'result') ?? at(data, 'subtype') ?? 'the agent reported an error') }]
    }
    default:
      return []
  }
}

/** One user message as Claude Code reads it on its input. */
export function userMessageLine(text: string): string {
  return `${JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text }] } })}\n`
}

/** The answer to a permission request. An allow echoes the call's input, as Claude Code expects. */
export function answerLine(id: string, allow: boolean, input: unknown): string {
  const response = allow ? { behavior: 'allow', updatedInput: input ?? {} } : { behavior: 'deny', message: 'denied' }
  return `${JSON.stringify({ type: 'control_response', response: { subtype: 'success', request_id: id, response } })}\n`
}

/** The arguments that put Claude Code on streaming JSON input and output, with permission asks sent to werk. */
export function claudeArgs(options: Pick<StartOptions, 'allowedTools' | 'resume' | 'permissionMode' | 'partialMessages'>): string[] {
  const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--permission-prompt-tool', 'stdio']
  if (options.partialMessages) args.push('--include-partial-messages')
  if (options.permissionMode) args.push('--permission-mode', options.permissionMode)
  if (options.allowedTools) args.push('--allowedTools', options.allowedTools.join(','))
  if (options.resume) args.push('--resume', options.resume)
  return args
}
