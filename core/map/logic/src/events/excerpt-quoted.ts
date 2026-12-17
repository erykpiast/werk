import type { ExcerptQuoted } from '../events.ts'
import type { FoldRegistry, WriteCheck } from '../fold-registry.ts'
import { outRefusal, removalHolding } from '../removal.ts'
import { newNode } from '../state.ts'

const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0
const isText = (value: unknown): value is string => typeof value === 'string' && value !== ''

/** The rule that a pointer part or the excerpt itself breaks, or undefined. A pointer is whole or the event is set aside (#map-excerpt-frozen). */
const check: WriteCheck<ExcerptQuoted> = (state, event) => {
  const { id, cite, text, pointer } = event
  if (!isText(id) || !isText(cite) || !id.startsWith(`${cite}:ex`) || !/^\d+$/.test(id.slice(cite.length + 3)))
    return `an excerpt id is the citing card's id, a colon, ex and a number: ${JSON.stringify(id)} is not one for ${JSON.stringify(cite)}`
  if (state.cards.has(id) || state.removed.has(id))
    return `#${id} is taken: an id is added once${removalHolding(state, id) ? ' and a removed node keeps its id' : ''}`
  const out = outRefusal(state, cite)
  if (out) return out
  const above = state.cards.get(cite)
  if (!above) return `no card #${cite} to cite the excerpt`
  if (above.kind !== 'card') return `#${cite} is not a card: only a card cites an excerpt`
  if (!isText(text)) return 'an excerpt holds words'
  if (pointer === null || typeof pointer !== 'object') return 'the pointer is missing'
  const { conversation, session, message, start, end, speaker, time } = pointer
  if (!isText(conversation)) return 'the pointer needs the conversation'
  if (!isText(session)) return 'the pointer needs the agent session id'
  if (!isCount(message)) return 'the pointer needs the message position, a whole number from zero'
  if (!isCount(start) || !isCount(end) || end <= start) return 'the pointer needs a span: a start and an end, with the end after the start'
  if (speaker !== 'person' && speaker !== 'agent') return 'the pointer needs the speaker, person or agent'
  if (!isText(time)) return 'the pointer needs the time the message was written'
  if (end - start !== text.length)
    return `the span is ${end - start} characters and the words are ${text.length}: an excerpt's span is as long as its words`
  return undefined
}

/** The excerpt enters as a decided ghost with the citing card's supported_by link held, so the two accept or discard together. */
export function registerExcerptQuoted(registry: FoldRegistry): void {
  registry.register<ExcerptQuoted>(
    'map:excerpt-quoted',
    (state, event) => {
      const { id, cite, text, pointer } = event
      state.cards.set(
        id,
        newNode(id, {
          kind: 'excerpt',
          title: text,
          status: 'decided',
          ghost: true,
          pointer: { ...pointer },
        }),
      )
      state.rank.set(id, state.nextRank++)
      state.order.push(id)
      state.links.push({ from: cite, to: id, type: 'supported_by', why: '' })
      for (const note of state.notes) if (note.id === id) note.earlier = true
    },
    check,
  )
}
