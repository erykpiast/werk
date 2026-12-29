/**
 * #chat-assistant-topics: draws the topic blocks on a log of the assistant: one chip above each
 * block and a tint of the topic's colour behind it. It reads each line's topic from the line's
 * element, so a repaint after any change gives the same result. topic-blocks.js decides.
 */
import { topicBlocks } from './topic-blocks.js'
import { topicChip, topicSlot } from './topics.js'

/** The elements that are one line each, straight in the log or in the element of a turn. */
const LINES = ['.msg', '.tool-group', '.turn-wait'].flatMap((line) => [`:scope > ${line}`, `:scope > .turn > ${line}`]).join(',')

/** @typedef {{ id: string, slug?: string }} Topic */

/**
 * Keeps a line's own topic on its element, or takes it off.
 * @param {HTMLElement} node
 * @param {Topic | undefined} topic
 */
export function setTopic(node, topic) {
  if (topic?.id) node.dataset.topic = topic.id
  else delete node.dataset.topic
  if (topic?.slug) node.dataset.slug = topic.slug
  else delete node.dataset.slug
}

/**
 * @param {HTMLElement | null} node
 * @returns {Topic | undefined}
 */
const topicFrom = (node) => (node?.dataset.topic ? { id: node.dataset.topic, slug: node.dataset.slug } : undefined)

/** @param {HTMLElement} node */
function lineOf(node) {
  const host = /** @type {HTMLElement} */ (node.parentElement)
  /** @param {string} name */
  const is = (name) => node.classList.contains(name)
  const turn = host.classList.contains('turn') ? host.dataset.turn : undefined
  const kind = is('you') ? 'you' : is('late') ? 'late' : is('agent') ? 'reply' : is('tool-group') ? 'call' : 'other'
  let topic = topicFrom(kind === 'call' ? node.querySelector('.tool-call[data-topic]') : node)
  // A message that the server filed under its topic with a line of its own.
  if (kind === 'you' && !topic && host.dataset.sent) topic = { id: host.dataset.sent }
  return { kind, turn, topic, end: Boolean(node.dataset.done) }
}

/**
 * @param {HTMLElement} node
 * @param {{ id?: string, last: boolean }} block
 */
function tint(node, block) {
  const slot = block.id ? `topic-tint-${topicSlot(block.id)}` : null
  for (const name of [...node.classList]) if (name.startsWith('topic-tint-') && name !== slot) node.classList.remove(name)
  node.classList.toggle('topic-tint', Boolean(slot))
  if (slot) node.classList.add(slot)
  node.classList.toggle('topic-end', block.last)
}

/**
 * A folded run can hold calls of two topics. A call of another topic than its block keeps a
 * chip of its own.
 * @param {HTMLElement} group
 * @param {string | undefined} id
 */
function paintCalls(group, id) {
  for (const call of /** @type {NodeListOf<HTMLElement>} */ (group.querySelectorAll('.tool-call'))) {
    const own = call.dataset.topic
    const chip = call.querySelector(':scope > .topic-chip')
    if (!own || own === id) chip?.remove()
    else if (!chip) call.insertAdjacentHTML('afterbegin', topicChip(topicFrom(call)))
  }
}

/** @param {HTMLElement} logEl */
export function paintTopicBlocks(logEl) {
  const nodes = /** @type {HTMLElement[]} */ ([...logEl.querySelectorAll(LINES)])
  const blocks = topicBlocks(nodes.map(lineOf))
  const heads = new Set()
  nodes.forEach((node, i) => {
    const block = /** @type {(typeof blocks)[number]} */ (blocks[i])
    tint(node, block)
    if (node.classList.contains('tool-group')) paintCalls(node, block.id)
    if (!block.first) return
    let head = /** @type {HTMLElement | null} */ (node.previousElementSibling)
    if (!head?.classList.contains('topic-head')) {
      head = document.createElement('div')
      node.before(head)
    }
    const chip = topicChip(block)
    if (head.dataset.chip !== chip) {
      head.className = `topic-head topic-tint topic-tint-${topicSlot(block.id)}`
      head.dataset.chip = chip
      head.innerHTML = chip
    }
    heads.add(head)
  })
  for (const head of logEl.querySelectorAll('.topic-head')) if (!heads.has(head)) head.remove()
}
