import type { Plan } from '../events.ts'
import type { MapState, Pointer } from '../state.ts'
import { requireId } from './shared.ts'

export interface QuoteRequest extends Pointer {
  /** The citing card. */
  card: string
  /** The words, exactly as the chat log holds them. */
  text: string
}

/** A quote writes one event: the excerpt, its pointer and the citing card's link. The id takes the first free number after ex. */
export function planQuote(state: MapState, request: QuoteRequest): Plan {
  const cite = requireId(request.card, 'a quote')
  let number = 1
  while (state.cards.has(`${cite}:ex${number}`) || state.removed.has(`${cite}:ex${number}`)) number++
  const id = `${cite}:ex${number}`
  const { card: _, text, ...pointer } = request
  const { message, start, end, speaker, session } = pointer
  return {
    events: [{ type: 'map:excerpt-quoted', id, cite, text, pointer }],
    lines: [
      `proposed the excerpt #${id} for #${cite}`,
      `message ${message}, span ${start} to ${end}, ${speaker}, session ${session}`,
      `It is a ghost: it is accepted or discarded with #${cite}.`,
    ],
  }
}
