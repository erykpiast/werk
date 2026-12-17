import type { MapOp } from './map-actions.ts'
import type { Thread } from './chat-thread.ts'

/** A map operation that the last line of an agent message offers, with the cards it names (#chat-next-map-answer). */
export interface MapOffer {
  op: MapOp
  ids: string[]
}

const OP = /\b(accept|remove)\s+((?:#[A-Za-z0-9_:.-]+)(?:\s*(?:,\s*(?:and\s+)?|\s+and\s+|\s*&\s*)#[A-Za-z0-9_:.-]+)*)/i

/** The operation and the card ids that the Next line of a message names, or undefined when it names none. */
export function mapOffer(message: string): MapOffer | undefined {
  const line = message
    .trimEnd()
    .split('\n')
    .at(-1)
    ?.replace(/\*\*|__|`/g, '')
  const start = line === undefined ? -1 : line.search(/\bNext:/i)
  if (line === undefined || start < 0) return undefined
  const found = OP.exec(line.slice(start + 'Next:'.length))
  if (!found) return undefined
  const ids = [...(found[2] ?? '').matchAll(/#([A-Za-z0-9_:.-]+)/g)].map((match) => (match[1] ?? '').replace(/[.:-]+$/, '')).filter((id) => id !== '')
  return ids.length === 0 ? undefined : { op: (found[1] ?? '').toLowerCase() as MapOp, ids: [...new Set(ids)] }
}

/** The offer of the newest turn: its last finished message, once the turn ended well. A later message of the person makes a newer turn, so it ends the offer. */
export function threadOffer(thread: Thread): (MapOffer & { turn: string }) | undefined {
  const turn = thread.turns.at(-1)
  if (!turn || turn.end === null || !turn.end.ok) return undefined
  const last = turn.blocks.findLast((block) => block.type === 'text' && block.done)
  const offer = last?.type === 'text' ? mapOffer(last.text) : undefined
  return offer && { ...offer, turn: turn.turn }
}

/** The cards of an offer that the person has completed so far. */
export interface OfferProgress {
  turn: string
  done: string[]
}

/**
 * One completed accept or remove. It counts only when the offer names that operation and that card. When every named card is done, the answer is the message
 * to send, such as "accepted #x, #y", and the progress ends. An action that no offer names sends nothing.
 */
export function completeOffer(
  progress: OfferProgress | undefined,
  offer: (MapOffer & { turn: string }) | undefined,
  done: { op: MapOp; id: string },
): { progress: OfferProgress | undefined; send: string | undefined } {
  if (!offer || offer.op !== done.op || !offer.ids.includes(done.id)) return { progress, send: undefined }
  const ids = new Set(progress?.turn === offer.turn ? progress.done : [])
  ids.add(done.id)
  if (!offer.ids.every((id) => ids.has(id))) return { progress: { turn: offer.turn, done: [...ids] }, send: undefined }
  const word = offer.op === 'accept' ? 'accepted' : 'removed'
  return { progress: undefined, send: `${word} ${offer.ids.map((id) => `#${id}`).join(', ')}` }
}
