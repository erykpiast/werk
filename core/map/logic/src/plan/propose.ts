import type { Plan } from '../events.ts'
import { parseOps } from '../ops.ts'
import { Refusal } from '../refusal.ts'
import type { ReasonChange } from '../state.ts'
import { maybeText, requireId } from './shared.ts'

export interface ProposeRequest {
  id: string
  title?: string
  why?: string
  /** The ops on the blocks of the old body: a JSON text, or the list itself. */
  ops?: unknown
  who?: string
  noBasis?: string
  unchallenged?: string
  /** One `target=reason` text for each link whose reason changes. */
  dependsWhy?: string[]
}

/** Reads `target=reason`: the reason is everything after the first equals sign, so a reason may hold one. */
function reasonOf(text: unknown): ReasonChange {
  const value = typeof text === 'string' ? text : ''
  const at = value.indexOf('=')
  if (at === -1) throw new Refusal(`a link reason is written <target>="<the new reason>", not ${JSON.stringify(value)}`)
  const target = value.slice(0, at).trim()
  return { to: target.startsWith('#') ? target.slice(1) : target, why: value.slice(at + 1) }
}

/**
 * One proposal stages one pending change on a real card. The event's own check reads the ops against the real body,
 * the link reasons against the card's links, and the one-pending-change rule, so the refusal is the same for every writer.
 */
export function planPropose(request: ProposeRequest): Plan {
  const id = requireId(request.id, 'a proposal')
  let ops: unknown
  if (request.ops !== undefined) {
    const parsed = parseOps(request.ops)
    if (!parsed.ok) throw new Refusal(parsed.error)
    ops = parsed.ops
  }
  const reasons = request.dependsWhy === undefined ? undefined : request.dependsWhy.map(reasonOf)
  const fields = {
    title: maybeText(request.title),
    why: maybeText(request.why),
    ops,
    who: maybeText(request.who),
    noBasis: maybeText(request.noBasis),
    unchallenged: maybeText(request.unchallenged),
    reasons,
  }
  return {
    events: [{ type: 'map:proposed', id, ...fields }],
    lines: [`proposed a change to #${id}: it waits for the person to accept it or discard it`],
  }
}
