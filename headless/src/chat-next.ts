/** The text between a pair of quote marks, or the bare token, that a Next line offers as a reply (#chat-next-shapes). */
interface Found {
  at: number
  reply: string
}

const ASKING = /\b(say|reply|tell me|answer|pick|choose)\b/gi
const QUOTE = /^(?:"([^"]*)"|“([^”]*)”|`([^`]*)`)/
const BARE = /^(?:\d+\b|[A-Z]\b)/
const SEPARATOR = /^(?:\s*,\s*(?:or\s+)?|\s+or\s+)/
const CLAUSE_END = /(?:[,.]|\b(?:and|then|or|otherwise))\s*$/i
const LATER_OR = /\bor\s+(?="|“|`)/gi

const quoted = (text: string): { reply: string; length: number } | undefined => {
  const match = QUOTE.exec(text)
  if (!match) return undefined
  return { reply: (match[1] ?? match[2] ?? match[3] ?? '').trim(), length: match[0].length }
}

const hasWord = (reply: string) => /[\p{L}\p{N}]/u.test(reply)

/** The items of a list that starts at `from`: each quoted phrase or bare number or capital letter, joined by commas and "or". */
function listAt(text: string, from: number, allowQuotes: boolean): { quotes: Found[]; bare: Found[] } {
  const quotes: Found[] = []
  const bare: Found[] = []
  let at = from
  for (;;) {
    const rest = text.slice(at)
    const q = quoted(rest)
    const b = BARE.exec(rest)
    if (q) {
      if (allowQuotes) quotes.push({ at, reply: q.reply })
      at += q.length
    } else if (b) {
      bare.push({ at, reply: b[0] })
      at += b[0].length
    } else break
    const sep = SEPARATOR.exec(text.slice(at))
    if (!sep) break
    at += sep[0].length
  }
  return { quotes, bare }
}

/** The replies that the last line of an agent message offers, in the order written, with no repeat. A message with no Next line offers none. */
export function nextReplies(message: string): string[] {
  const line = message
    .trimEnd()
    .split('\n')
    .at(-1)
    ?.replace(/\*\*|__/g, '')
  const start = line === undefined ? -1 : line.search(/\bNext:/i)
  if (line === undefined || start < 0) return []
  const text = line.slice(start + 'Next:'.length)

  const found: Found[] = []
  for (const match of text.matchAll(ASKING)) {
    const word = match[1]?.toLowerCase() ?? ''
    const before = text.slice(0, match.index)
    if (before.trim() !== '' && !CLAUSE_END.test(before)) continue
    const asks = word !== 'pick' && word !== 'choose'
    let from = match.index + match[0].length
    const rest = text.slice(from)
    // "with" after an asking word, and "option" after pick or choose, are filler.
    const filler = (asks ? /^\s+with\b/i : /^\s+option\b/i).exec(rest)
    if (filler) from += filler[0].length
    from += /^\s*/.exec(text.slice(from))?.[0].length ?? 0
    const { quotes, bare } = listAt(text, from, asks)
    found.push(...quotes)
    // A list of bare numbers or letters needs two or more.
    if (bare.length >= 2) found.push(...bare)
  }
  const first = Math.min(...found.map((f) => f.at))
  for (const match of text.matchAll(LATER_OR)) {
    const at = match.index + match[0].length
    if (at <= first) continue
    const q = quoted(text.slice(at))
    if (q) found.push({ at, reply: q.reply })
  }
  const replies = found
    .sort((a, b) => a.at - b.at)
    .map((f) => f.reply)
    .filter(hasWord)
  return [...new Set(replies)]
}
