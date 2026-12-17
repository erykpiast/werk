import { type Plan, REOPEN_REASONS, type ReopenReason } from '../events.ts'
import { deriveMarks } from '../marks.ts'
import { Refusal } from '../refusal.ts'
import type { MapState } from '../state.ts'
import { maybeText, requireId, text } from './shared.ts'

export interface ReopenRequest {
  id: string
  reason?: string
  why?: string
}

const list = (ids: string[]) => ids.map((id) => `#${id}`).join(', ')

/** The state as it will be once the reopen is applied, so that the marks it makes can be read before the write. */
function afterReopen(state: MapState, id: string, reason: ReopenReason, why: string): MapState {
  const line = state.line + 1
  const postponed = new Map(state.postponed)
  postponed.delete(id)
  const changes = [...state.changes]
  if (reason === 'postponed') postponed.set(id, { why, at: '', line })
  else changes.push({ id, kind: reason, why, at: '', line })
  return { ...state, changes, postponed }
}

/**
 * A reopen is one event. No reason means invalidated. The lines name the cards that the reopen marks, so the agent
 * that made it reads each one before its turn ends (#map-review-agent-change).
 */
export function planReopen(state: MapState, request: ReopenRequest): Plan {
  const id = requireId(request.id, 'a reopen')
  const reason = maybeText(request.reason) ?? 'invalidated'
  if (!(REOPEN_REASONS as readonly string[]).includes(reason))
    throw new Refusal(`a reopen is postponed, invalidated or rejected, not ${JSON.stringify(reason)}`)
  const why = text(request.why)
  const lines = [`#${id} is reopened as ${reason}`]
  const before = deriveMarks(state)
  const after = deriveMarks(afterReopen(state, id, reason as ReopenReason, why))
  const fresh = (now: ReadonlySet<string>, was: ReadonlySet<string>) => [...now].filter((card) => !was.has(card))
  const stale = fresh(after.stale, before.stale)
  const paused = fresh(after.paused, before.paused)
  if (stale.length > 0)
    lines.push(
      `marked stale: ${list(stale)}. Read each one and the reason on its link, then confirm it with werk rederive <id> --confirm <ids of its depends_on targets>, or propose an amend`,
    )
  if (paused.length > 0) lines.push(`paused: ${list(paused)}. A paused card needs no review: deciding #${id} again ends the pause`)
  return { events: [{ type: 'map:reopened', id, reason, why }], lines }
}
