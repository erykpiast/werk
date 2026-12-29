/**
 * #map-manager-request: `werk request` puts a request to the map manager in its queue. The
 * request carries a brief and a pointer to the conversation: its name and a span of its chat
 * log. The server hands the requests to the manager one at a time, in arrival order
 * (#map-manager). This is the way the assistant and its subagents get a map change, since
 * every map write from them refuses (#map-manager-only-writer).
 */
import { chatPositions, describeConvoDisk } from '../convos.ts'
import { appendQueue, readQueue } from '../map-queue.ts'
import { type MapRequest, nextRequestId, spanText } from '../map-requests.ts'
import { ROLE_ENV } from '../instructions.ts'
import { mapRequestRefusal } from '../map-write-guard.ts'
import { registerVerb } from '../verbs.ts'

const flagStr = (v: string | true | undefined) => (typeof v === 'string' ? v : undefined)

function position(v: string | true | undefined, name: string): number | undefined {
  if (v === undefined) return undefined
  if (typeof v !== 'string' || !/^\d+$/.test(v)) throw new Error(`--${name} takes a line position of the chat log, a whole number`)
  return Number(v)
}

/** With no span given: from the third last message of the person to the end of the log, the
 *  part of the talk where a decision most often settles. */
function defaultSpan(chatPath: string): { from: number; to: number } | undefined {
  const lines = chatPositions(chatPath)
  if (!lines.length) return undefined
  const yours = lines.filter((l) => l.m?.from === 'you')
  return { from: yours.at(-3)?.pos ?? 0, to: lines.at(-1)!.pos }
}

registerVerb({
  name: 'request',
  summary:
    'request "<brief>" [--convo <name>] [--from <n>] [--to <n>] [--topic <tN>]   queue a map change for the map manager, with a pointer to the conversation (#map-manager-request)',
  run: ({ positional, flags }) => {
    const refusal = mapRequestRefusal(process.env[ROLE_ENV])
    if (refusal) throw new Error(refusal)
    const brief = positional.join(' ').trim()
    if (!brief) throw new Error('request needs a brief: the decision in one sentence')
    const name = flagStr(flags.convo) ?? process.env.WERK_CONVO
    if (!name) throw new Error('request needs --convo <name>: the conversation where the decision settled')
    const convo = describeConvoDisk(name)
    if (!convo) throw new Error(`no conversation named "${name}". Run "werk convos" to see them.`)
    let from = position(flags.from, 'from')
    let to = position(flags.to, 'to')
    if (from !== undefined && to !== undefined && from > to) throw new Error('--from must not be after --to')
    if (from === undefined && to === undefined) ({ from, to } = defaultSpan(convo.chatPath) ?? {})
    const topic = flagStr(flags.topic)
    if (topic !== undefined && !/^t\d+$/.test(topic)) throw new Error('--topic takes a topic id such as t3')
    const queue = readQueue()
    const ahead = queue.filter((r) => r.state !== 'done').length
    const req: MapRequest = {
      id: nextRequestId(queue),
      at: new Date().toISOString(),
      brief,
      convo: name,
      ...(from === undefined ? {} : { from }),
      ...(to === undefined ? {} : { to }),
      ...(topic ? { topic } : {}),
    }
    appendQueue({ type: 'request', ...req })
    return [
      // No request number: an agent that reads it repeats it to the person.
      `queued for the map manager: "${brief}"`,
      `  pointer: ${name}, ${spanText(req)}`,
      `  ${ahead === 0 ? 'no request is ahead of it' : `${ahead} ${ahead === 1 ? 'request is' : 'requests are'} ahead of it`}`,
    ]
  },
})
