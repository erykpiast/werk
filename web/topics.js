/**
 * #chat-assistant-topics: the pane draws each topic of the assistant in its own colour. A topic
 * id is `t` and a counter, and the counter picks one of a small fixed set of colour roles, so
 * a topic keeps its colour in every page and after a reload. Pure: a topic in, a class or
 * HTML out.
 */

/** How many topic colour roles the stylesheet defines: --topic-1 to --topic-6. */
export const TOPIC_COLOURS = 6

const PREFIX = /^\s*\[(t\d+)(?:[ \t]+[A-Za-z0-9][A-Za-z0-9._-]*)?\][ \t]*/

/** The topic that a text starts with, such as a task's description, or none. */
export function topicOfText(text) {
  const id = PREFIX.exec(String(text ?? ''))?.[1]
  return id ? { id } : undefined
}

/**
 * The text of a reply that stands under the topic, without its prefixes. A reply streams as
 * one block, and a line with a prefix starts the part of another topic. Text before the first
 * prefix is under no topic.
 */
export function textUnder(text, id) {
  let here = false
  const kept = []
  for (const line of String(text ?? '').split('\n')) {
    const at = topicOfText(line)?.id
    if (at) here = at === id
    if (here) kept.push(line.replace(PREFIX, ''))
  }
  return kept.join('\n').trim()
}

/** The colour slot of a topic id, 1 to TOPIC_COLOURS. An id with no counter takes slot 1. */
export function topicSlot(id) {
  const n = Number(/^t(\d+)$/.exec(String(id ?? ''))?.[1] ?? 1)
  return ((Math.max(n, 1) - 1) % TOPIC_COLOURS) + 1
}

/** The text of a block without the topic prefix that the chip now shows. */
export function stripTopic(text) {
  return String(text ?? '').replace(PREFIX, '')
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

/** The chip of a topic: its id and slug, in the topic's colour. Empty for no topic. */
export function topicChip(topic) {
  if (!topic?.id) return ''
  const label = topic.slug ? `${topic.id} ${topic.slug}` : topic.id
  return `<span class="topic-chip topic-c${topicSlot(topic.id)}" data-topic="${esc(topic.id)}">${esc(label)}</span>`
}
