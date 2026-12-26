/**
 * #chat-assistant-topics: the assistant files each message under a topic, a counter plus a
 * slug such as `t1 board-layout`. It writes the topic as a prefix of each reply block, and the
 * program reads the prefix into a field, so the pane can colour it. It writes the topic id at
 * the start of each background subagent's description too, so the program can stamp that
 * topic on the subagent's later result. Pure: text in, topics out.
 */

export type Topic = { id: string; slug?: string }

/** `[t3 retries]` or `[t3]` at the start of a line. */
const PREFIX = /^\[(t\d+)(?:[ \t]+([A-Za-z0-9][A-Za-z0-9._-]*))?\][ \t]*/
const PREFIX_LINE = /^\[t\d+(?:[ \t]+[A-Za-z0-9][A-Za-z0-9._-]*)?\]/m

/** The topic at the start of `text`, if any. */
export function topicOf(text: string): Topic | undefined {
  const m = PREFIX.exec(text.trimStart())
  if (!m) return undefined
  return m[2] ? { id: m[1], slug: m[2] } : { id: m[1] }
}

/**
 * One reply block cut at each line that starts with a topic prefix: a reply that touches two
 * topics is two blocks. Text before the first prefix is a block with no topic. The prefix stays
 * in each block's text, so the chat log keeps what the agent said word for word.
 */
export function splitTopicBlocks(text: string): Array<{ topic?: Topic; text: string }> {
  if (!PREFIX_LINE.test(text)) return [{ text }]
  const out: Array<{ topic?: Topic; text: string }> = []
  let current: string[] = []
  const flush = () => {
    const block = current.join('\n').trim()
    if (block) {
      const topic = topicOf(block)
      out.push(topic ? { topic, text: block } : { text: block })
    }
    current = []
  }
  for (const line of text.split('\n')) {
    if (PREFIX.test(line) && current.length) flush()
    current.push(line)
  }
  flush()
  return out.length ? out : [{ text }]
}

/** The text of a block without its topic prefix, as the pane shows it beside the chip. */
export function withoutTopic(text: string): string {
  return text.trimStart().replace(PREFIX, '')
}

/** What a finished background task reported, read from Claude Code's notification. */
export type TaskNotice = { taskId?: string; toolUseId?: string; status?: string; summary?: string }

const tag = (text: string, name: string) => new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(text)?.[1].trim() || undefined

/** The notification Claude Code adds to the conversation when a background task ends, as a
 *  `<task-notification>` block. Anything else is not a notification. */
export function parseNotification(text: string): TaskNotice | undefined {
  if (!text.includes('<task-notification>')) return undefined
  const notice: TaskNotice = {}
  const taskId = tag(text, 'task-id')
  const toolUseId = tag(text, 'tool-use-id')
  const status = tag(text, 'status')
  const summary = tag(text, 'summary')
  if (taskId) notice.taskId = taskId
  if (toolUseId) notice.toolUseId = toolUseId
  if (status) notice.status = status
  if (summary) notice.summary = summary
  return notice
}

/** The one line a late result shows in the pane: what ended, and how. */
export function lateResultLine(description: string | undefined, notice: TaskNotice): string {
  const what = description ? withoutTopic(description) : (notice.summary ?? 'A background task')
  const how = notice.status && notice.status !== 'completed' ? ` (${notice.status})` : ''
  return `◀ ${what}${how}`
}
