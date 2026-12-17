import type { Plan } from '../events.ts'
import type { MapState } from '../state.ts'
import { isHeld } from '../tree.ts'
import { requireId, text } from './shared.ts'

export interface LinkRequest {
  from: string
  to: string
  type: string
  why?: string
}

export type UnlinkRequest = Omit<LinkRequest, 'why'>

/** A link is held while either end is a ghost. */
export function planLink(state: MapState, request: LinkRequest): Plan {
  const from = requireId(request.from, 'a link')
  const to = requireId(request.to, 'a link')
  const held = isHeld(state, { from, to, type: 'depends_on', why: '' })
  return {
    events: [{ type: 'map:linked', from, to, link: request.type, why: text(request.why) }],
    lines: [`linked #${from} --${request.type}--> #${to}${held ? ' (held: it goes live once both ends are real)' : ''}`],
  }
}

export function planUnlink(request: UnlinkRequest): Plan {
  const from = requireId(request.from, 'an unlink')
  const to = requireId(request.to, 'an unlink')
  return { events: [{ type: 'map:unlinked', from, to, link: request.type }], lines: [`unlinked #${from} --${request.type}--> #${to}`] }
}
