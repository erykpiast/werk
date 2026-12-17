/** The input fields that say what a tool call does, in the order the line looks at them (#chat-tool-collapse). */
const MAIN_INPUT = ['command', 'file_path', 'path', 'pattern', 'url', 'query', 'description'] as const

/** About how many characters of a call's main input the closed line keeps. */
export const LINE_LIMIT = 80

export interface ToolCall {
  id: string
  name: string
  input: unknown
  /** The result text, once the call ended. */
  output?: string
  failed?: boolean
  /** When the call started and ended, in milliseconds. A call read from the stored log has neither. */
  startedAt?: number
  endedAt?: number
}

/** The first line of the first non-empty main input of a call, cut to about 80 characters, or '' when the call has none. */
export function mainInput(input: unknown): string {
  if (input === null || typeof input !== 'object') return ''
  const fields = input as Record<string, unknown>
  for (const key of MAIN_INPUT) {
    const value = fields[key]
    if (typeof value !== 'string' || value.trim() === '') continue
    const first = value.split('\n').find((line) => line.trim() !== '') as string
    const line = first.trim()
    return line.length > LINE_LIMIT ? `${line.slice(0, LINE_LIMIT - 1)}…` : line
  }
  return ''
}

/** The words of a closed run: the latest call's tool and main input, then the count of calls. A call with no main input shows the tool name only. */
export function runLine(calls: ToolCall[]): { call: string; count: string } {
  const latest = calls.at(-1)
  const main = latest ? mainInput(latest.input) : ''
  return {
    call: latest ? (main === '' ? latest.name : `${latest.name} ${main}`) : '',
    count: `${calls.length} ${calls.length === 1 ? 'call' : 'calls'}`,
  }
}

/** The seconds a call has run or took, or null when its start is not known. */
export function callSeconds(call: ToolCall, now: number): number | null {
  if (call.startedAt === undefined) return null
  return Math.max(0, Math.floor(((call.endedAt ?? now) - call.startedAt) / 1000))
}

/** A call that was stored as one line of the chat log: the tool name, a space, and the input as JSON. */
export function parseCallText(text: string): { name: string; input: unknown } {
  const space = text.indexOf(' ')
  if (space < 0) return { name: text, input: {} }
  try {
    return { name: text.slice(0, space), input: JSON.parse(text.slice(space + 1)) }
  } catch {
    return { name: text.slice(0, space), input: text.slice(space + 1) }
  }
}
