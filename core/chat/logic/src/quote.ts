import type { ChatLine } from './types.ts'

/** What a search for words in a conversation found (#map-excerpt-unique). A position counts every line of the chat log from zero. */
export type QuoteMatch =
  | { found: 'one'; message: number; start: number; end: number; line: ChatLine }
  | { found: 'none' }
  /** The words are in several messages. `count` is the number of messages. */
  | { found: 'messages'; count: number }
  /** The words start in one message more than once. `count` is the number of starts. */
  | { found: 'within'; message: number; count: number }
  /** The one match is in a message with no time or no session, so it cannot be pointed at (#map-excerpt-pointer). */
  | { found: 'unattributed'; message: number; missing: string[] }

/** Every character position where the words start in a text, also where two occurrences overlap. */
export function startsIn(text: string, words: string): number[] {
  const starts: number[] = []
  for (let at = text.indexOf(words); at !== -1; at = text.indexOf(words, at + 1)) starts.push(at)
  return starts
}

/** Finds the words among the spoken messages. A tool call, a tool result and text the tooling added never hold a quote. */
export function findQuote(messages: ChatLine[], words: string): QuoteMatch {
  if (words === '') return { found: 'none' }
  const hits: { message: number; starts: number[] }[] = []
  messages.forEach((line, message) => {
    if (line.kind !== 'spoken') return
    const starts = startsIn(line.text, words)
    if (starts.length > 0) hits.push({ message, starts })
  })
  const [first] = hits
  if (!first) return { found: 'none' }
  if (hits.length > 1) return { found: 'messages', count: hits.length }
  if (first.starts.length > 1) return { found: 'within', message: first.message, count: first.starts.length }
  const line = messages[first.message] as ChatLine
  const missing = [line.at === '' ? 'time' : '', line.session === '' ? 'session' : ''].filter(Boolean)
  if (missing.length > 0) return { found: 'unattributed', message: first.message, missing }
  const start = first.starts[0] as number
  return { found: 'one', message: first.message, start, end: start + words.length, line }
}

/** The sentence that says why a quote wrote nothing, or undefined when the quote found its one place. */
export function quoteProblem(match: QuoteMatch, conversation: string): string | undefined {
  switch (match.found) {
    case 'one':
      return undefined
    case 'none':
      return `no exact match: the words are in no spoken message of the conversation ${conversation}`
    case 'messages':
      return `the words are in ${match.count} messages of the conversation ${conversation}: quote more of the sentence so that one message holds them`
    case 'within':
      return `the words occur ${match.count} times in message ${match.message}: quote more of the sentence so that they occur once`
    case 'unattributed':
      return `the one match is in message ${match.message}, which has no ${match.missing.join(' or ')}: a message like that cannot be pointed at`
  }
}
