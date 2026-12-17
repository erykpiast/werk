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

/** Turns one line of Claude Code's streaming JSON output into werk events. A line it does not know gives none. */
export function parseLine(line: string): HarnessEvent[] {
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
    case 'assistant': {
      const events: HarnessEvent[] = []
      for (const block of list(at(data, 'message', 'content'))) {
        const text = at(block, 'text')
        if (at(block, 'type') === 'text' && typeof text === 'string') events.push({ type: 'text', text })
        else if (at(block, 'type') === 'tool_use')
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
      if (ok) return [{ type: 'end', ok, costUsd }]
      return [{ type: 'end', ok, costUsd, error: String(at(data, 'result') ?? at(data, 'subtype') ?? 'the agent reported an error') }]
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
export function claudeArgs(options: Pick<StartOptions, 'allowedTools' | 'resume'>): string[] {
  const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--permission-prompt-tool', 'stdio']
  if (options.allowedTools) args.push('--allowedTools', options.allowedTools.join(','))
  if (options.resume) args.push('--resume', options.resume)
  return args
}
