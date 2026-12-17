import type { Plan } from '../events.ts'
import { Refusal } from '../refusal.ts'
import { requireId } from './shared.ts'

export interface StatusRequest {
  id: string
  status: string
}

/** A status change is one event. The event's own check runs the decide check, so a refusal appends nothing. */
export function planStatus(request: StatusRequest): Plan {
  const id = requireId(request.id, 'a status change')
  if (typeof request.status !== 'string' || request.status === '') throw new Refusal('a status change names the status: open, proto or decided')
  return { events: [{ type: 'map:status-set', id, status: request.status }], lines: [`#${id} is now ${request.status}`] }
}
