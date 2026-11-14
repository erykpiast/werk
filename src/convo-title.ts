/**
 * #chat-title: a conversation's title is made once, after its first turn, by a small model
 * that reads the first message and the reply. Pure text in and out; the process that asks
 * the model is convo-titler.ts.
 */

const MAX_TITLE = 60
/** A message is cut before it goes in, so a pasted file does not make a long call. */
const MAX_INPUT = 1500

const cut = (text: string) => (text.length > MAX_INPUT ? `${text.slice(0, MAX_INPUT)}…` : text)

export function titlePrompt(first: string, reply: string): string {
  return [
    'Name the topic of this conversation in at most six words, in lower case, with no quotes and no full stop.',
    'Reply with the name only.',
    '',
    `First message:\n${cut(first)}`,
    '',
    `Reply:\n${cut(reply)}`,
  ].join('\n')
}

/** A model's answer as a title: its first line, without quotes, a trailing full stop or a
 *  leading label, cut to a length that fits a tab. Null when nothing usable is left. */
export function cleanTitle(raw: string): string | null {
  const line = raw.split('\n').find((l) => l.trim()) ?? ''
  const title = line
    .trim()
    .replace(/^(title|name)\s*:\s*/i, '')
    .replace(/^["'`“”‘’]+|["'`“”‘’]+$/g, '')
    .replace(/\.+$/, '')
    .trim()
  if (!title) return null
  return title.length > MAX_TITLE ? `${title.slice(0, MAX_TITLE - 1).trimEnd()}…` : title
}
