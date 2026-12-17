import type { ChatKind, ChatLine } from './types.ts'

const KINDS: readonly ChatKind[] = ['spoken', 'tool_call', 'tool_result', 'tooling']

/** One chat log line as the file holds it: JSON on one line. */
export const serializeLine = (line: ChatLine): string => `${JSON.stringify(line)}\n`

const unreadable = (): ChatLine => ({ speaker: 'agent', at: '', session: '', kind: 'unreadable', text: '' })

/** One stored line. A line that cannot be read, or has an unknown kind, keeps its place and holds no text. */
export function parseStoredLine(text: string): ChatLine {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return unreadable()
  }
  if (data === null || typeof data !== 'object') return unreadable()
  const { speaker, at, session, kind, text: body } = data as Record<string, unknown>
  if ((speaker !== 'person' && speaker !== 'agent') || typeof at !== 'string' || typeof session !== 'string' || typeof body !== 'string')
    return unreadable()
  if (!KINDS.includes(kind as ChatKind)) return unreadable()
  return { speaker, at, session, kind: kind as ChatKind, text: body }
}

/** The messages of a chat log file, in order. */
export const readMessages = (fileText: string): ChatLine[] =>
  fileText
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map(parseStoredLine)

/** The line that tells the agent which card the person has open. */
export const openCardText = (card: string): string => `The person has the card #${card.replace(/^#/, '')} open.`

/** What the agent is sent for one message: the open card, when there is one, then the person's words. */
export const turnText = (message: string, card: string | undefined): string => (card ? `${openCardText(card)}\n\n${message}` : message)

/** Whether the end of a turn is Claude Code saying that the stored session no longer exists (#chat-resume). */
export const isNoSuchSession = (error: string | undefined): boolean => /no conversation found with session id/i.test(error ?? '')
