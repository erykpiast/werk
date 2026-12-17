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
  const { speaker, at, session, kind, text: body, turn } = data as Record<string, unknown>
  if ((speaker !== 'person' && speaker !== 'agent') || typeof at !== 'string' || typeof session !== 'string' || typeof body !== 'string')
    return unreadable()
  if (!KINDS.includes(kind as ChatKind)) return unreadable()
  const stored: ChatLine = { speaker, at, session, kind: kind as ChatKind, text: body }
  if (typeof turn === 'string') stored.turn = turn
  return stored
}

/** The messages of a chat log file, in order. */
export const readMessages = (fileText: string): ChatLine[] =>
  fileText
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map(parseStoredLine)

/** The part of a card that the agent is told about. The program fills it from the map. */
export interface OpenCard {
  id: string
  title: string
  kind: string
  status: string
  /** Who decides, when the card says. */
  who?: string
  why: string
  children: { id: string; title: string }[]
  dependsOn: { id: string; title: string }[]
}

/** The id the turn names when the message has no card, or comes from the home: the requirements top card (#chat-open-card). */
export const HOME_CARD = 'what'

const refs = (cards: { id: string; title: string }[]) => cards.map((c) => `#${c.id} ${c.title}`).join('; ')

/** The whole card as a compact block, or the line that says the map holds no such card. Each labelled line is left out when it is empty. */
export function cardBlock(id: string, card: OpenCard | undefined): string {
  if (!card) return `[the map is now at #${id} — the map holds no card with this id]`
  const labelled: [string, string][] = [
    ['kind', card.kind],
    ['status', card.status],
    ['who decides', card.who ?? ''],
    ['why', card.why.replace(/\s+/g, ' ').trim()],
    ['children', refs(card.children)],
    ['depends_on', refs(card.dependsOn)],
  ]
  const lines = labelled.filter(([, value]) => value !== '').map(([label, value]) => `${label}: ${value}`)
  return [`[the map is now at #${card.id} — ${card.title}]`, ...lines].join('\n')
}

/** The one-line reminder that names the open card. */
export const cardReminder = (id: string, card: OpenCard | undefined): string =>
  card ? `[still on #${card.id} — ${card.title}]` : `[still on #${id} — the map holds no card with this id]`

/** What the agent is sent for one message: the open card line or block, then the person's words (#chat-open-card). */
export const turnText = (message: string, openCard: string): string => `${openCard}\n\n${message}`

/** Whether the end of a turn is Claude Code saying that the stored session no longer exists (#chat-resume). */
export const isNoSuchSession = (error: string | undefined): boolean => /no conversation found with session id/i.test(error ?? '')

/** Whether a retry cannot fix the error of an exit: a login problem, a missing credential, a bad flag, or a session that does not exist (#chat-crash-retry). */
export const isUnretryable = (error: string | undefined): boolean =>
  isNoSuchSession(error) ||
  /not logged in|\/login|log in|login required|credential|api[ _-]?key|unauthori[sz]ed|authenticat|unknown (option|argument|flag)|unrecognized (option|argument|flag)|invalid (option|flag|argument)|bad flag/i.test(
    error ?? '',
  )
