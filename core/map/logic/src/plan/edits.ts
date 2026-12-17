import type { Plan } from '../events.ts'
import { maybeText, requireId } from './shared.ts'

export interface MoveRequest {
  id: string
  parent: string
}

export interface RetitleRequest {
  id: string
  title: string
}

export interface EditRequest {
  id: string
  body?: string
  why?: string
  who?: string
  noBasis?: string
  unchallenged?: string
}

export function planMove(request: MoveRequest): Plan {
  const id = requireId(request.id, 'a move')
  const parent = requireId(request.parent, 'a move')
  return { events: [{ type: 'map:moved', id, parent }], lines: [`moved #${id} under #${parent}`] }
}

export function planRetitle(request: RetitleRequest): Plan {
  const id = requireId(request.id, 'a retitle')
  return { events: [{ type: 'map:retitled', id, title: request.title }], lines: [`retitled #${id}`] }
}

/** One edit is one event, so a call that changes words and settings together is refused by the event's own check. */
export function planEdit(request: EditRequest): Plan {
  const id = requireId(request.id, 'an edit')
  const fields = {
    body: maybeText(request.body),
    why: maybeText(request.why),
    who: maybeText(request.who),
    noBasis: maybeText(request.noBasis),
    unchallenged: maybeText(request.unchallenged),
  }
  return { events: [{ type: 'map:edited', id, ...fields }], lines: [`edited #${id}`] }
}
