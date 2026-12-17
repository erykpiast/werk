// #chat-next-shapes: the replies that the last line of an agent message offers, read by one
// fixed text rule. The pane makes each a button (#chat-next-button); the chat-pane waits and
// the next-button measures read the same rule, so a button and its count never disagree.

/** A reply in straight quotes, curly quotes or backticks. One group per kind of quote. */
const QUOTE = String.raw`"([^"\n]+)"|“([^”\n]+)”|\x60([^\x60\n]+)\x60`
/** A bare number, or a capital letter from A to H: `1`, `12`, `1A`, `B`. */
const BARE = String.raw`(\d{1,2}[A-H]?|[A-H])(?![\w-])`
/** The words that ask for a reply. */
const ASK = '(?:say|reply|tell me|answer)'
/** An asking word opens a clause: at the start, or after a comma, a full stop, and, then, or,
 *  otherwise. So "the title should say "paused"" offers nothing. */
const LEAD = String.raw`(?:^|[.,;:]\s+|\b(?:and|then|or|otherwise)\s+)`

/** One item: a quoted reply or a bare one, with an optional "option" and bold around it. */
const ITEM = new RegExp(String.raw`^(?:options?\s+)?[*_]*(?:${QUOTE}|${BARE})[*_]*`)
/** Between two items: a comma, "or", or both, and the asking word again if the agent repeats it. */
const SEP = new RegExp(String.raw`^\s*(?:,\s*(?:or\s+)?|\s+or\s+)(?:${ASK}\s+(?:with\s+)?)?`)
/** Where a list starts. Pick and choose take bare items only: a quote after them names a
 *  control on the screen, as in pick "Opus" in a tab. */
const START = new RegExp(
  String.raw`${LEAD}(?:(${ASK})\s+(?:with\s+)?(?=(?:options?\s+)?[*_]*["“\x60\dA-H])|(?:pick|choose)\s+(?=(?:options?\s+)?[\dA-H]))`,
  'gi',
)
/** Once the line offers a reply, a quoted phrase after a later "or" is one more. */
const OR_QUOTE = new RegExp(String.raw`\bor\s+(?:${ASK}\s+)?(?:${QUOTE})`, 'gi')

/** The items of one list, from its first item to the first gap that is not a separator. */
function items(rest, bareOnly) {
  const out = []
  let s = rest
  for (;;) {
    const m = ITEM.exec(s)
    if (!m) break
    const quoted = m[1] ?? m[2] ?? m[3]
    if (quoted != null && bareOnly) break
    out.push({ text: (quoted ?? m[4]).trim(), quoted: quoted != null })
    s = s.slice(m[0].length)
    const sep = SEP.exec(s)
    if (!sep) break
    s = s.slice(sep[0].length)
  }
  return out
}

/**
 * The replies that the last line of an agent message offers, in the order written, each once.
 * An empty list when the line holds no `Next:` or offers no reply.
 */
export function nextOffers(text) {
  const last = (text ?? '').trimEnd().split('\n').pop() ?? ''
  const at = last.indexOf('Next:')
  if (at < 0) return []
  const line = last.slice(at + 5).replace(/^[*_\s]+/, '')
  const found = []
  for (const m of line.matchAll(START)) {
    const list = items(line.slice(m.index + m[0].length), !m[1])
    // One bare number or letter is not an offer: "choose option C on #x" names a choice.
    if (list.length < 2 && !list.some((i) => i.quoted)) continue
    found.push(...list.map((i) => i.text))
  }
  if (found.length) for (const m of line.matchAll(OR_QUOTE)) found.push((m[1] ?? m[2] ?? m[3]).trim())
  // A placeholder such as "…" is not a reply.
  return [...new Set(found.filter((t) => /[\p{L}\p{N}]/u.test(t)))]
}

/** A map operation at the start of a clause, then its card ids joined by commas and "and". */
const MAP_OP = new RegExp(
  String.raw`${LEAD}(accept|remove)\s+((?:[*_\x60]*#[A-Za-z0-9][\w.:-]*[*_\x60]*(?:\s*,\s*(?:and\s+)?|\s+and\s+)?)+)`,
  'gi',
)

/**
 * #chat-next-map-answer: the map operations that the last line of an agent message offers, as
 * `{ op, id }` pairs in the order written. A ✓ or ✕ on every one of them answers the offer.
 */
export function mapOffers(text) {
  const last = (text ?? '').trimEnd().split('\n').pop() ?? ''
  const at = last.indexOf('Next:')
  if (at < 0) return []
  const line = last.slice(at + 5).replace(/^[*_\s]+/, '')
  const found = []
  for (const m of line.matchAll(MAP_OP)) {
    const op = m[1].toLowerCase()
    for (const [, id] of m[2].matchAll(/#([A-Za-z0-9](?:[\w.:-]*\w)?)/g))
      if (!found.some((f) => f.op === op && f.id === id)) found.push({ op, id })
  }
  return found
}
