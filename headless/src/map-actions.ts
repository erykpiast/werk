import { call, CallError } from './call.ts'

/** The two writes that the map page makes, and no other (#ui-page-writes). */
export type MapOp = 'accept' | 'remove'

/** Fired on the document when the person completed an accept or a remove in the map. The chat pane listens (#chat-next-map-answer). */
export const MAP_DONE_EVENT = 'werk:map-done'
/** Fired on the document when an accept was refused for a fact that a decided card lacks. The chat pane sends it as the person's message (#ui-accept-refusal). */
export const MAP_REFUSED_EVENT = 'werk:map-refused'

export interface MapDone {
  op: MapOp
  id: string
}

export interface MapRefused {
  id: string
  text: string
}

/** The code that the server gives an accept that a decided card would not survive. */
const MISSING_FACT = 'missing-fact'

/** Asks the server to accept a pending change or a ghost. The server checks that it is still pending and appends the same events as the command line. */
export const acceptCard = (id: string): Promise<{ lines: string[] }> => call('map.accept', { id, actor: 'you' })

/** Removes a real card or option at once. With `reparent`, its direct children move up to its parent. */
export const removeCard = (id: string, reparent: boolean): Promise<{ lines: string[] }> => call('map.remove', { id, reparent, actor: 'you' })

/** Whether a failed call is the refusal that goes to the chat: a decided card would lack a fact. */
export const isMissingFact = (error: unknown): boolean => error instanceof CallError && error.code === MISSING_FACT

/** The message that a refused accept sends: the card id and the refusal. */
export const refusalMessage = (id: string, refusal: string): string => `#${id} refused: ${refusal}`

export function announceDone(target: EventTarget, done: MapDone): void {
  target.dispatchEvent(new CustomEvent<MapDone>(MAP_DONE_EVENT, { detail: done }))
}

export function announceRefused(target: EventTarget, refused: MapRefused): void {
  target.dispatchEvent(new CustomEvent<MapRefused>(MAP_REFUSED_EVENT, { detail: refused }))
}

/** How long a warning stays up, in milliseconds. */
export const WARNING_MS = 8000

/** Shows a warning in the slot of the page, and hides it again after a few seconds. */
export function showMapWarning(doc: Document, text: string): void {
  const slot = doc.querySelector<HTMLElement>('[data-slot="map-warning"]')
  if (!slot) return
  slot.textContent = text
  slot.hidden = false
  const view = doc.defaultView
  const timer = Number(slot.dataset.timer)
  if (timer > 0) view?.clearTimeout(timer)
  slot.dataset.timer = String(view?.setTimeout(() => (slot.hidden = true), WARNING_MS) ?? 0)
}
