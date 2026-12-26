/**
 * #chat-assistant: what the pane shows of the assistant's conversation. It is the assistant's
 * own messages and calls, and a short name for each subagent. No subagent command, output or
 * prompt shows. The server uses it for the history and the pane for what arrives live.
 * Pure: a message or a task list in, the answer out.
 */

const NAME_LIMIT = 60

/** A line with `own` was written for the assistant alone. A log also holds older lines, with
 *  no mark, where the lines of subagents mix with the assistant's. Of those, only the shapes
 *  that the assistant writes stay: the person's words, a block or a call with a topic, a map
 *  request, a message to a subagent, and each system line but a late result with no topic.
 *  An id that ends in `x<n>` is a block that never streamed, as a subagent's block does. */
function wroteIt(m) {
  if (m.own || m.from === 'you') return true
  if (m.from === 'agent') return !!m.topic
  if (m.from === 'system') return !m.late || !!m.topic
  if (m.from !== 'tool') return false
  return !!m.topic || (!/:x\d+$/.test(m.id ?? '') && /^(Bash werk request |SendMessage$)/.test(m.text))
}

/** Whether a line shows. A tool result does not: it carries what a command or a subagent
 *  returned. The person's own answer to a question is the one result that does. */
export function shownInAssistant(m) {
  return m.from === 'result' ? !!m.answer : wroteIt(m)
}

/** The background tasks the assistant's line names. A task with no `own` mark and a shell
 *  type can be a command of a subagent, so it does not show. */
export function shownTasks(tasks) {
  return tasks.filter((t) => t.own || t.type !== 'local_bash')
}

/** A task's name in the line: the first line of its description, cut when it is long. */
export function shortName(text) {
  const line =
    String(text ?? '')
      .split('\n')
      .find((l) => l.trim())
      ?.trim() ?? ''
  return line.length > NAME_LIMIT ? `${line.slice(0, NAME_LIMIT - 1)}\u2026` : line
}
