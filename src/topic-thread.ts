/**
 * #chat-assistant-topics: the lines of one topic, read from the whole chat log of the
 * assistant. A message of the person that was sent from the view of a topic is in that topic
 * alone. Every other message of the person takes the topics of the reply in its turn. Pure:
 * log lines in, the lines of the topic out.
 */

import { shownInAssistant } from '../web/assistant-view.js'
import type { ChatMessage } from './agent.ts'
import type { Topic } from './topics.ts'

/** A topic by its id, with the latest slug that the log gives it. */
export function topicNamed(log: ChatMessage[], id: string): Topic {
  const slug = log.findLast((m) => m.topic?.id === id && m.topic.slug)?.topic?.slug
  return slug ? { id, slug } : { id }
}

/** The highest topic counter in the log, 0 with no topic. */
export function lastTopicNumber(log: ChatMessage[]): number {
  return log.reduce((max, m) => Math.max(max, Number(m.topic?.id.slice(1) ?? 0)), 0)
}

/** The turns whose reply has a block or a call under the topic. */
function turnsOf(log: ChatMessage[], id: string): Set<string> {
  const turns = new Set<string>()
  for (const m of log) if (m.turn && m.topic?.id === id && m.from !== 'you' && shownInAssistant(m)) turns.add(m.turn)
  return turns
}

/**
 * The topic each message was sent under, by its turn: the message's own, or the one of the
 * line that the server filed it with. Such a message is in no other topic.
 */
function sentTopics(log: ChatMessage[]): Map<string, string> {
  const sent = new Map<string, string>()
  for (const m of log) {
    const filed = m.from === 'you' || (m.from === 'system' && !m.text)
    if (filed && m.turn && m.topic) sent.set(m.turn, m.topic.id)
  }
  return sent
}

/**
 * The lines of each turn stay together, under the turn's first line, as in the whole chat
 * (#chat-turns): a reply that ends after a second message was sent stays above it.
 */
function byTurn(log: ChatMessage[], lines: ChatMessage[]): ChatMessage[] {
  const at = new Map(log.map((m, i) => [m, i]))
  const first = new Map<string, number>()
  log.forEach((m, i) => {
    if (m.turn && !first.has(m.turn)) first.set(m.turn, i)
  })
  const place = (m: ChatMessage) => (m.turn ? first.get(m.turn)! : at.get(m)!)
  return lines.toSorted((a, b) => place(a) - place(b) || at.get(a)! - at.get(b)!)
}

/**
 * The line that files a sent message under its topic when the stored message carries none.
 * A live agent keeps the code it started with across a hot reload, and an older one stores no
 * topic. The line has no text, so it shows nowhere, and it gives its turn the topic.
 */
export function topicMark(log: ChatMessage[], turn: string, id: string): ChatMessage | undefined {
  const said = log.findLast((m) => m.from === 'you' && m.turn === turn)
  if (!said || said.topic) return undefined
  return { at: said.at, from: 'system', text: '', turn, topic: { id }, own: true }
}

/**
 * The lines of a topic, each turn together, and the time of the person's last message in the
 * whole log: an offer of the assistant from before it is closed.
 */
export function topicThread(log: ChatMessage[], id: string): { topic: Topic; messages: ChatMessage[]; lastSaid: string | null } {
  const turns = turnsOf(log, id)
  const sent = sentTopics(log)
  const belongs = (m: ChatMessage) => {
    if (!shownInAssistant(m) || (m.from === 'system' && !m.text)) return false
    if (m.topic) return m.topic.id === id
    // The person's words and their answer to a question have no topic of their own. In a turn
    // that was sent under a topic they are in that one alone, else in each topic of the reply.
    if ((m.from !== 'you' && m.from !== 'result') || !m.turn) return false
    const under = sent.get(m.turn)
    return under ? under === id : turns.has(m.turn)
  }
  const messages = byTurn(log, log.filter(belongs))
  return { topic: topicNamed(log, id), messages, lastSaid: log.findLast((m) => m.from === 'you')?.at ?? null }
}
