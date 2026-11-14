/**
 * #chat-next-clicks, #chat-next-typed: every next-action offer in the chat logs, paired with
 * the person's answer to it.
 *
 * An offer spans the same messages as a button wait (#ms-outcome-chat-wait): it starts at the
 * first agent message whose last line offers a reply, and the person's next message in that
 * conversation answers it. Agent messages in between that offer more replies join the same
 * offer, because every one of their buttons stays clickable until that answer.
 */

/** How the person answered: a button, typing one of the offered replies, or typing other text. */
export type NextAnswerKind = 'click' | 'offered' | 'other'

export type NextOffer = {
  convo: string
  /** When the first agent message of the offer was written. */
  at: string
  /** The last line of the latest agent message that offered a reply. */
  line: string
  /** Every reply that the offer's buttons carried, in order, each once. */
  replies: string[]
  /** Absent while the person has not answered. */
  answer?: { at: string; text: string; kind: NextAnswerKind }
}

/** The longest answer text kept. The panel shows the text; the count needs none of it. */
const KEEP = 300

/** A reply as compared: no case, no quotes or bold around it, no end punctuation, single spaces. */
export function sameReply(typed: string, offered: string): boolean {
  const norm = (s: string) =>
    s
      .trim()
      .replace(/^["“”'`*_\s]+|["“”'`*_\s.!?,;:]+$/g, '')
      .replace(/\s+/g, ' ')
      .toLowerCase()
  const t = norm(typed)
  return t !== '' && t === norm(offered)
}

/**
 * An answer whose line does not record whether a button sent it was written before the chat
 * log recorded that. A click and typing look the same there, so its offer is left out.
 */
export function nextAnswers(chats: { convo: string; text: string }[], offersOf: (text: string) => string[]): NextOffer[] {
  const out: NextOffer[] = []
  const unrecorded = new Set<NextOffer>()
  for (const { convo, text } of chats) {
    let open: NextOffer | undefined
    for (const m of jsonl(text)) {
      const at = typeof m.at === 'string' ? m.at : ''
      const said = String(m.text ?? '')
      if (m.from === 'you') {
        if (open && m.via !== 'button' && m.via !== 'typed') unrecorded.add(open)
        else if (open) {
          const kind: NextAnswerKind =
            m.via === 'button' ? 'click' : open.replies.some((r) => sameReply(said, r)) ? 'offered' : 'other'
          open.answer = { at, text: said.length > KEEP ? `${said.slice(0, KEEP)}…` : said, kind }
        }
        open = undefined
      } else if (m.from === 'agent') {
        const replies = offersOf(said)
        if (!replies.length) continue
        const line = said.trimEnd().split('\n').pop() ?? ''
        if (open) {
          open.line = line
          open.replies = [...new Set([...open.replies, ...replies])]
        } else {
          open = { convo, at, line, replies }
          out.push(open)
        }
      }
    }
  }
  return out.filter((o) => !unrecorded.has(o)).sort((x, y) => x.at.localeCompare(y.at))
}

function jsonl(text: string): any[] {
  const out: any[] = []
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    try {
      out.push(JSON.parse(line))
    } catch {
      // A line cut off mid-write: skip it.
    }
  }
  return out
}
