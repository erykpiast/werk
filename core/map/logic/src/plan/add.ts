import type { Plan } from '../events.ts'
import { ROOT_IDS } from '../state.ts'
import { maybeText, requireId, text } from './shared.ts'

export interface AddRequest {
  id: string
  title: string
  kind?: string
  why?: string
  body?: string
  parent?: string
  status?: string
  who?: string
  /** The written reason for waiving the basis. */
  noBasis?: string
  /** The written reason for weighing no option. */
  unchallenged?: string
  whyNot?: string
  url?: string
  finding?: string
  obligation?: string
}

/** An add proposes a ghost. A card added with no parent goes under the first top card in the same event. */
export function planAdd(request: AddRequest): Plan {
  const id = requireId(request.id, 'an add')
  const kind = request.kind ?? 'card'
  const parent = maybeText(request.parent) === undefined ? null : requireId(request.parent, 'a parent')
  return {
    events: [
      {
        type: 'map:node-added',
        id,
        kind,
        title: text(request.title),
        why: text(request.why),
        body: text(request.body),
        status: request.status ?? 'open',
        who: request.who ?? null,
        parent: kind === 'card' ? (parent ?? ROOT_IDS[0]) : parent,
        whyNot: text(request.whyNot),
        url: text(request.url),
        finding: text(request.finding),
        noBasis: text(request.noBasis),
        unchallenged: text(request.unchallenged),
        obligation: text(request.obligation),
      },
    ],
    lines: [
      `proposed #${id} (${kind}) — ${text(request.title)}`,
      'It is a ghost: it counts nowhere until the person accepts it, and its words are frozen.',
    ],
  }
}
