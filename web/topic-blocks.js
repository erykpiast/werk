/**
 * #chat-assistant-topics: which topic each line of the assistant's chat stands under, so the
 * whole chat can draw one chip above each run of lines of one topic. Pure: the lines in the
 * order the pane shows them in, the topic and the block edges of each line out.
 *
 * A line keeps the topic it was stored with: a reply block, a background call, a late result,
 * and a message sent from the view of a topic. Nothing replaces it.
 * A message of the person with none takes the topic of the first reply block of its turn that
 * has one, or of the turn's first call with one while no block has. Until then it has none.
 * A late result with none stays with none.
 * Each other line takes the topic of the line above it in its turn, or else of the line below.
 * A line or a call that still has none, between two lines of one topic, joins their block, so
 * a line such as a resumed session does not split it.
 *
 * A line is `{ kind, turn?, topic?, end? }`. `kind` is `you`, `reply`, `call`, `late` or
 * `other`, and `end` marks the line that ends a reply.
 */

/** @typedef {{ id: string, slug?: string }} Topic */
/** @typedef {{ kind: string, turn?: string, topic?: Topic, end?: boolean }} Line */
/** @typedef {{ id?: string, slug?: string, first: boolean, last: boolean }} Block */

/**
 * Lines with a turn group by it. A run of lines with none is one group up to its end line.
 * @param {Line[]} lines
 */
function groupsOf(lines) {
  /** @type {number[][]} */
  const groups = []
  /** @type {Map<string, number[]>} */
  const turns = new Map()
  /** @type {number[] | null} */
  let run = null
  lines.forEach((line, i) => {
    if (line.turn) {
      run = null
      let group = turns.get(line.turn)
      if (!group) {
        group = []
        turns.set(line.turn, group)
        groups.push(group)
      }
      group.push(i)
      return
    }
    if (!run) {
      run = []
      groups.push(run)
    }
    run.push(i)
    if (line.end) run = null
  })
  return groups
}

/**
 * The topic the reply gives a message: `after` holds the lines of its turn that follow it.
 * @param {Line[]} lines
 * @param {number[]} after
 */
function replyTopic(lines, after) {
  /** @type {Topic | undefined} */
  let called
  for (const i of after) {
    const { kind, topic } = /** @type {Line} */ (lines[i])
    if (kind === 'you') break
    if (kind === 'reply' && topic) return topic
    if (kind === 'call') called ??= topic
  }
  return called
}

/**
 * Gives each line of one group that has no topic the one above it, or else the one below.
 * @param {Line[]} lines
 * @param {number[]} group
 * @param {(Topic | undefined)[]} topics
 */
function fill(lines, group, topics) {
  /** @type {Topic | undefined} */
  let above
  /** @type {number[]} */
  let waiting = []
  for (const i of group) {
    const kind = lines[i]?.kind
    if (topics[i]) {
      for (const w of waiting) topics[w] = topics[i]
      waiting = []
      above = topics[i]
    } else if (kind === 'you' || kind === 'late') {
      // A message or a result of no topic takes none from its neighbours, and passes none on.
      above = undefined
      waiting = []
    } else if (above) topics[i] = above
    else waiting.push(i)
  }
}

/**
 * Joins two parts of one topic over the lines between them that have no topic. A message and
 * a result of no topic stay apart, and so does what follows them.
 * @param {Line[]} lines
 * @param {(Topic | undefined)[]} topics
 */
function join(lines, topics) {
  /** @type {Topic | undefined} */
  let above
  /** @type {number[]} */
  let between = []
  lines.forEach(({ kind }, i) => {
    const topic = topics[i]
    if (topic) {
      if (above?.id === topic.id) for (const b of between) topics[b] = above
      above = topic
      between = []
    } else if (kind === 'other' || kind === 'call') between.push(i)
    else {
      above = undefined
      between = []
    }
  })
}

/**
 * For each line: `{ id, slug, first, last }`. `id` is absent for a line of no topic. `first`
 * and `last` mark the edges of a block, a run of lines of one topic. The slug is the latest
 * one that any line gives the id.
 * @param {Line[]} lines
 * @returns {Block[]}
 */
export function topicBlocks(lines) {
  const topics = lines.map((l) => l.topic)
  for (const group of groupsOf(lines)) {
    group.forEach((i, n) => {
      if (lines[i]?.kind === 'you' && !topics[i]) topics[i] = replyTopic(lines, group.slice(n + 1))
    })
    fill(lines, group, topics)
  }
  join(lines, topics)
  const slugs = new Map()
  for (const { topic } of lines) if (topic?.slug) slugs.set(topic.id, topic.slug)
  return topics.map((topic, i) => {
    const id = topic?.id
    if (!id) return { first: false, last: false }
    return { id, slug: slugs.get(id), first: topics[i - 1]?.id !== id, last: topics[i + 1]?.id !== id }
  })
}

/**
 * The topic a reply that still streams starts with, or none.
 * @param {string | null | undefined} text
 * @returns {Topic | undefined}
 */
export function topicOfStream(text) {
  const m = /^\s*\[(t\d+)(?:[ \t]+([A-Za-z0-9][A-Za-z0-9._-]*))?\]/.exec(String(text ?? ''))
  const id = m?.[1]
  if (!id) return undefined
  return m[2] ? { id, slug: m[2] } : { id }
}
