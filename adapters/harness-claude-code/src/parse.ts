import type { AnswerOptions, HarnessEvent, StartOptions } from '@werk/harness-port'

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

/** The tokens in use after one model call of the conversation: its input, output, cache-read and cache-creation tokens. A call of a subagent is not the conversation's own, and a message with no counts gives none. */
function contextTokens(data: unknown): number | undefined {
  if (typeof at(data, 'parent_tool_use_id') === 'string') return undefined
  const usage = at(data, 'message', 'usage')
  if (usage === null || typeof usage !== 'object') return undefined
  const counts = ['input_tokens', 'output_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens'].map((key) => at(usage, key))
  if (!counts.some((count) => typeof count === 'number')) return undefined
  return counts.reduce<number>((sum, count) => sum + (typeof count === 'number' ? count : 0), 0)
}

/** The context window of each model that the result of a turn lists. */
function windowsOf(usage: unknown): Record<string, number> | undefined {
  if (usage === null || typeof usage !== 'object') return undefined
  const windows: Record<string, number> = {}
  for (const [model, entry] of Object.entries(usage)) {
    const window = at(entry, 'contextWindow')
    if (typeof window === 'number' && window > 0) windows[model] = window
  }
  return Object.keys(windows).length > 0 ? windows : undefined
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
      if (at(data, 'subtype') === 'background_tasks') return [{ type: 'background', tasks: list(at(data, 'tasks')) }]
      const sessionId = at(data, 'session_id')
      if (at(data, 'subtype') !== 'init' || typeof sessionId !== 'string') return []
      const named = at(data, 'slash_commands')
      if (!Array.isArray(named)) return [{ type: 'session', sessionId }]
      const commands = named.flatMap((name) => (typeof name === 'string' && name.replace(/^\//, '') !== '' ? [name.replace(/^\//, '')] : []))
      return [{ type: 'session', sessionId, commands }]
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
      const context = contextTokens(data)
      if (context !== undefined) events.push({ type: 'context', tokens: context })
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
    case 'control_request': {
      if (at(data, 'request', 'subtype') !== 'can_use_tool') return []
      const ask: HarnessEvent = {
        type: 'ask',
        id: String(at(data, 'request_id')),
        tool: String(at(data, 'request', 'tool_name')),
        input: at(data, 'request', 'input') ?? {},
      }
      const reason = at(data, 'request', 'decision_reason')
      if (typeof reason === 'string' && reason !== '') ask.reason = reason
      const { rules, directories } = suggestionsOf(at(data, 'request', 'permission_suggestions'))
      if (rules.length > 0) ask.rules = rules
      if (directories.length > 0) ask.directories = directories
      return [ask]
    }
    case 'result': {
      const ok = at(data, 'is_error') !== true && at(data, 'subtype') === 'success'
      const cost = at(data, 'total_cost_usd')
      const costUsd = typeof cost === 'number' ? cost : null
      const duration = at(data, 'duration_ms')
      const timing = typeof duration === 'number' ? { durationMs: duration } : {}
      const windows = windowsOf(at(data, 'modelUsage'))
      const reported = windows ? { windows } : {}
      if (ok) return [{ type: 'end', ok, costUsd, ...timing, ...reported }]
      return [
        {
          type: 'end',
          ok,
          costUsd,
          ...timing,
          ...reported,
          error: String(at(data, 'result') ?? at(data, 'subtype') ?? 'the agent reported an error'),
        },
      ]
    }
    default:
      return []
  }
}

const strings = (value: unknown): string[] => list(value).filter((item): item is string => typeof item === 'string')

/** The allow rules and the folders that a request suggests. A suggestion of another shape is left out. */
export function suggestionsOf(suggestions: unknown): { rules: string[]; directories: string[] } {
  const rules: string[] = []
  const directories: string[] = []
  for (const suggestion of list(suggestions)) {
    if (at(suggestion, 'type') === 'addDirectories') directories.push(...strings(at(suggestion, 'directories')))
    if (at(suggestion, 'type') !== 'addRules' || at(suggestion, 'behavior') !== 'allow') continue
    for (const rule of list(at(suggestion, 'rules'))) {
      const tool = at(rule, 'toolName')
      const content = at(rule, 'ruleContent')
      if (typeof tool !== 'string') continue
      rules.push(typeof content === 'string' && content !== '' ? `${tool}(${content})` : tool)
    }
  }
  return { rules, directories }
}

/** The updates that apply allow rules and folders to the live session: the inverse of suggestionsOf. */
export function sessionPermissions(rules: string[], directories: string[]): unknown[] {
  const updates: unknown[] = []
  if (rules.length > 0) {
    const parsed = rules.map((rule) => {
      const match = /^([^(]+)\((.*)\)$/s.exec(rule)
      return match ? { toolName: match[1], ruleContent: match[2] } : { toolName: rule }
    })
    updates.push({ type: 'addRules', rules: parsed, behavior: 'allow', destination: 'session' })
  }
  if (directories.length > 0) updates.push({ type: 'addDirectories', directories, destination: 'session' })
  return updates
}

/** One user message as Claude Code reads it on its input. */
export function userMessageLine(text: string): string {
  return `${JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text }] } })}\n`
}

/** The request that stops the turn Claude Code works on. The session stays open and the turn ends with a result. */
export function interruptLine(id: string): string {
  return `${JSON.stringify({ type: 'control_request', request_id: id, request: { subtype: 'interrupt' } })}\n`
}

/** The answer to a permission request. An allow echoes the call's input, as Claude Code expects. */
export function answerLine(id: string, allow: boolean, input: unknown, options: AnswerOptions & { permissions?: unknown[] } = {}): string {
  const permissions = options.always && options.permissions && options.permissions.length > 0 ? { updatedPermissions: options.permissions } : {}
  const response = allow
    ? { behavior: 'allow', updatedInput: input ?? {}, ...permissions }
    : { behavior: 'deny', message: options.message ?? 'denied' }
  return `${JSON.stringify({ type: 'control_response', response: { subtype: 'success', request_id: id, response } })}\n`
}

/** The arguments that put Claude Code on streaming JSON input and output, with permission asks sent to werk. */
export function claudeArgs(
  options: Pick<
    StartOptions,
    'allowedTools' | 'resume' | 'permissionMode' | 'partialMessages' | 'addDirs' | 'appendSystemPrompt' | 'agents' | 'model' | 'advisor' | 'effort'
  >,
): string[] {
  const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--permission-prompt-tool', 'stdio']
  if (options.partialMessages) args.push('--include-partial-messages')
  if (options.permissionMode) args.push('--permission-mode', options.permissionMode)
  if (options.allowedTools) args.push('--allowedTools', options.allowedTools.join(','))
  if (options.addDirs && options.addDirs.length > 0) args.push('--add-dir', ...options.addDirs)
  if (options.appendSystemPrompt) args.push('--append-system-prompt', options.appendSystemPrompt)
  if (options.agents && Object.keys(options.agents).length > 0) args.push('--agents', JSON.stringify(options.agents))
  if (options.model) args.push('--model', options.model)
  if (options.effort) args.push('--effort', options.effort)
  // The advisor is Claude Code's own setting, so it travels as an inline settings value.
  if (options.advisor) args.push('--settings', JSON.stringify({ advisorModel: options.advisor }))
  if (options.resume) args.push('--resume', options.resume)
  return args
}
