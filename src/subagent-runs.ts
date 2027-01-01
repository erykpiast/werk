/**
 * #chat-subagent-logs: the runs of the subagents of one conversation, for the Flow view's list
 * of chats. A run comes from three places: the call in the chat log, the lines that werk kept
 * of the subagent, and the tasks that the agent reports as running. A subagent that another
 * subagent started has its call in the lines of its parent. Pure: lines in, runs out.
 */
import { type Topic, topicOf } from './topics.ts'

/** One kept line of a subagent. `parent` is the id of the call that started the subagent. */
export type SubLine = { at: string; parent: string; name?: string; from: string; text: string; error?: boolean }

/** What a run takes from a line of the chat log. */
type ChatLine = { at: string; from: string; text: string; id?: string; toolUse?: string; topic?: Topic }

export type Run = {
  id: string
  /** As the caller wrote it, with its topic prefix. */
  description: string
  topic?: Topic
  /** The run that started this one. Absent for a subagent of the conversation's own agent. */
  parent?: string
  running: boolean
  lines: SubLine[]
  lastAt: string
  /** Why the run has no line. */
  noLog?: string
}

export const NO_LINE_YET = 'No line yet. Lines appear here as the subagent writes.'
export const NO_LOG_NESTED =
  'No log. werk got no line from this run. A subagent that another subagent starts in the background sends werk nothing. Its state follows the subagent that started it.'
export const NO_LOG_OLD = 'No log. This run is from before werk kept the logs of subagents.'
export const NO_LOG_LOST = 'No log. werk got no line from this run. The server or the agent can have stopped before the subagent wrote one.'

const CALL = /^(?:Agent|Task) +(.+)$/

/** The description a call's line names, when the line is a call. */
const calledIn = (line: { from: string; text: string }) => (line.from === 'tool' ? CALL.exec(line.text)?.[1] : undefined)

/** A call's line is cut when it is long, so a description can be the start of another one. */
const same = (short: string, full: string) => short === full || (short.endsWith('…') && full.startsWith(short.slice(0, -1)))

type Draft = Omit<Run, 'running' | 'noLog' | 'lastAt' | 'lines'> & { startedAt: string; lines: SubLine[] }

export function subagentRuns(input: {
  chat: ChatLine[]
  records: SubLine[]
  /** The descriptions of the subagents that the live agent reports as running. */
  running: string[]
  /** When werk kept its first line of any subagent, or null for never. */
  recordsSince: string | null
}): Run[] {
  const kept = new Map<string, SubLine[]>()
  for (const line of input.records) {
    const list = kept.get(line.parent)
    if (list) list.push(line)
    else kept.set(line.parent, [line])
  }

  const runs = new Map<string, Draft>()
  const add = (id: string, description: string, startedAt: string, topic?: Topic, parent?: string) => {
    runs.set(id, { id, description, startedAt, lines: kept.get(id) ?? [], ...(topic ? { topic } : {}), ...(parent ? { parent } : {}) })
  }
  const slugs = new Map<string, string>()
  for (const m of input.chat) {
    if (m.topic?.slug) slugs.set(m.topic.id, m.topic.slug)
    const called = calledIn(m)
    if (!called) continue
    const id = m.toolUse ?? m.id ?? m.at
    const description = kept.get(id)?.[0]?.name ?? called
    add(id, description, m.at, m.topic ?? topicOf(description))
  }

  // The kept runs with no call in the chat log. Most have their call in another run.
  const loose = new Set<string>()
  for (const [id, lines] of kept) {
    if (runs.has(id)) continue
    loose.add(id)
    const description = lines[0]?.name ?? 'a subagent'
    add(id, description, lines[0]?.at ?? '', topicOf(description))
  }

  for (const parent of [...runs.values()]) {
    let n = 0
    for (const line of parent.lines) {
      const called = calledIn(line)
      if (!called) continue
      n++
      const child = [...runs.values()].find((r) => loose.has(r.id) && r.id !== parent.id && same(called, r.description))
      if (child) {
        loose.delete(child.id)
        child.parent = parent.id
      } else {
        const id = `${parent.id}.${n}`
        add(id, called, line.at, topicOf(called), parent.id)
      }
    }
  }

  // A task of the agent's own names its run by the description alone. The latest run takes it.
  const running = new Set<string>()
  const latest = [...runs.values()].filter((r) => !r.parent).sort((a, b) => b.startedAt.localeCompare(a.startedAt))
  for (const description of input.running) {
    const run = latest.find((r) => !running.has(r.id) && same(r.description, description))
    if (run) running.add(run.id)
  }

  const lastAt = (r: Draft) => r.lines.at(-1)?.at ?? r.startedAt
  // A nested run has no task of its own here. While it runs, its parent waits and writes
  // nothing, so a parent that wrote later has its report. A run with no line follows its parent.
  const isRunning = (r: Draft, seen: Set<string>): boolean => {
    if (!r.parent) return running.has(r.id)
    const parent = runs.get(r.parent)
    if (!parent || seen.has(r.id)) return false
    seen.add(r.id)
    return isRunning(parent, seen) && (!r.lines.length || lastAt(parent) <= lastAt(r))
  }
  const topicIn = (r: Draft, seen: Set<string>): Topic | undefined => {
    if (r.topic || !r.parent || seen.has(r.id)) return r.topic
    seen.add(r.id)
    const parent = runs.get(r.parent)
    return parent && topicIn(parent, seen)
  }

  return [...runs.values()].map((r) => {
    const now = isRunning(r, new Set())
    const topic = topicIn(r, new Set())
    const slug = topic && (topic.slug ?? slugs.get(topic.id))
    const noLog = r.lines.length
      ? undefined
      : r.parent
        ? NO_LOG_NESTED
        : now
          ? NO_LINE_YET
          : !input.recordsSince || r.startedAt < input.recordsSince
            ? NO_LOG_OLD
            : NO_LOG_LOST
    return {
      id: r.id,
      description: r.description,
      ...(topic ? { topic: { id: topic.id, ...(slug ? { slug } : {}) } } : {}),
      ...(r.parent ? { parent: r.parent } : {}),
      running: now,
      lines: r.lines,
      lastAt: lastAt(r),
      ...(noLog ? { noLog } : {}),
    }
  })
}
