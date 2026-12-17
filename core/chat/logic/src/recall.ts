import type { ChatKind, ChatLine } from './types.ts'

/** One conversation as `convos` lists it. */
export interface ConvoSummary {
  name: string
  /** The session of the agent that runs the conversation now, or the last one that the log names. */
  session: string
  /** Every session that the log names, oldest first. */
  sessions: string[]
  /** The card that the person had open at the latest turn that named one. */
  card: string
  /** The number of messages that the person sent. */
  turns: number
  /** When the last line was written, or an empty string when the log is empty. */
  lastActivity: string
}

/** The open card that a tooling line names, or undefined when the line is something else. */
const cardOf = (line: ChatLine): string | undefined =>
  line.kind === 'tooling' ? /^The person has the card #(\S+) open\.$/.exec(line.text)?.[1] : undefined

export function summarize(name: string, messages: ChatLine[], stored: string | undefined): ConvoSummary {
  const sessions = [...new Set(messages.map((line) => line.session).filter((session) => session !== ''))]
  const card = [...messages].reverse().map(cardOf).find(Boolean) ?? ''
  return {
    name,
    session: stored ?? sessions[sessions.length - 1] ?? '',
    sessions: stored !== undefined && !sessions.includes(stored) ? [...sessions, stored] : sessions,
    card,
    turns: messages.filter((line) => line.speaker === 'person' && line.kind === 'spoken').length,
    lastActivity: [...messages].reverse().find((line) => line.at !== '')?.at ?? '',
  }
}

export type Resolved = { ok: true; convo: ConvoSummary } | { ok: false; error: string }

/**
 * A reference names a conversation by a session id, a card id, a name or the start of a session id, tried in that order.
 * A reference that fits two conversations at the step where it first fits is ambiguous.
 */
export function resolveConvo(convos: ConvoSummary[], reference: string): Resolved {
  const ref = reference.replace(/^#/, '')
  if (ref === '') return { ok: false, error: 'a reference is a session, a card or a conversation name' }
  const steps: ((convo: ConvoSummary) => boolean)[] = [
    (convo) => convo.sessions.includes(ref),
    (convo) => convo.card === ref,
    (convo) => convo.name === ref,
    (convo) => convo.sessions.some((session) => session.startsWith(ref)),
  ]
  for (const fits of steps) {
    const found = convos.filter(fits)
    if (found.length === 1) return { ok: true, convo: found[0] as ConvoSummary }
    if (found.length > 1) return { ok: false, error: `${reference} fits ${found.length} conversations: ${found.map((c) => c.name).join(', ')}` }
  }
  return { ok: false, error: `no conversation matches ${reference}: werk convos lists them` }
}

export type RecallKind = ChatKind | 'thinking'

export interface RecallLine {
  speaker: ChatLine['speaker']
  at: string
  session: string
  kind: RecallKind
  text: string
}

/** A message with the position it has among all lines of the chat log, counted from zero. */
export interface Numbered {
  position: number
  line: RecallLine
}

export interface RecallOptions {
  /** Every term must occur in a message, in any case. */
  grep: string[]
  /** The visible messages added on each side of a match. */
  context: number
  /** Keeps the last N messages of the result. */
  tail: number | undefined
  /** Shows tool calls, tool results and the text that the tooling added. */
  tools: boolean
  thinking: boolean
}

const shown = (kind: RecallKind, options: RecallOptions): boolean => {
  if (kind === 'spoken') return true
  if (kind === 'thinking') return options.thinking
  if (kind === 'unreadable') return false
  return options.tools
}

/** The messages to print: the visible ones that match every term, with context, then the last N. Positions stay those of the whole log. */
export function recallLines(lines: RecallLine[], options: RecallOptions): Numbered[] {
  const visible: Numbered[] = lines.map((line, position) => ({ position, line })).filter(({ line }) => shown(line.kind, options))
  const terms = options.grep.map((term) => term.toLowerCase())
  const matches = (entry: Numbered) => terms.every((term) => entry.line.text.toLowerCase().includes(term))
  const keep = new Set<number>()
  visible.forEach((entry, at) => {
    if (!matches(entry)) return
    for (let near = Math.max(0, at - options.context); near <= Math.min(visible.length - 1, at + options.context); near++) keep.add(near)
  })
  const chosen = terms.length === 0 ? visible : visible.filter((_, at) => keep.has(at))
  return options.tail === undefined ? chosen : chosen.slice(Math.max(0, chosen.length - options.tail))
}

/** One block per message: its position, speaker, time and kind, then its text cut to a length. */
export function formatRecall(entries: Numbered[], maxChars: number): string {
  if (entries.length === 0) return 'no messages\n'
  return entries
    .map(({ position, line }) => {
      const cut = line.text.length > maxChars ? `${line.text.slice(0, maxChars)}… (${line.text.length - maxChars} more characters)` : line.text
      return `[${position}] ${line.speaker} ${line.at} ${line.kind}${line.session ? ` ${line.session.slice(0, 8)}` : ''}\n${cut}\n`
    })
    .join('\n')
}

/** The lines of Claude Code's own transcript for one session, one for each text, thinking, tool call or tool result block. */
export function rawLines(fileText: string): RecallLine[] {
  const out: RecallLine[] = []
  for (const text of fileText.split('\n')) {
    if (text.trim() === '') continue
    let entry: { type?: string; timestamp?: string; sessionId?: string; message?: { content?: unknown } }
    try {
      entry = JSON.parse(text)
    } catch {
      continue
    }
    if (entry.type !== 'user' && entry.type !== 'assistant') continue
    const speaker = entry.type === 'user' ? 'person' : 'agent'
    const base = { speaker, at: entry.timestamp ?? '', session: entry.sessionId ?? '' } as const
    const content = entry.message?.content
    if (typeof content === 'string') out.push({ ...base, kind: 'spoken', text: content })
    else if (Array.isArray(content)) {
      for (const block of content as Record<string, unknown>[]) {
        if (block.type === 'text' && typeof block.text === 'string') out.push({ ...base, kind: 'spoken', text: block.text })
        else if (block.type === 'thinking' && typeof block.thinking === 'string') out.push({ ...base, kind: 'thinking', text: block.thinking })
        else if (block.type === 'tool_use') out.push({ ...base, kind: 'tool_call', text: `${String(block.name)} ${JSON.stringify(block.input)}` })
        else if (block.type === 'tool_result')
          out.push({ ...base, kind: 'tool_result', text: typeof block.content === 'string' ? block.content : JSON.stringify(block.content) })
      }
    }
  }
  return out
}
