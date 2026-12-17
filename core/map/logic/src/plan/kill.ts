import type { Plan } from '../events.ts'
import { Refusal } from '../refusal.ts'
import { maybeText, requireId, text } from './shared.ts'

export interface KillRequest {
  id: string
  form?: string
  source?: string
  metric?: string
  threshold?: string
  window?: string
  minSample?: string | number
  text?: string
  reason?: string
  reviewDate?: string
  fallback?: string
  clear?: boolean
}

export interface KillStateRequest {
  id: string
  n: string | number
  state: string
  detail?: string
}

/** A kill call adds one criterion in one form, or clears them all. The event's own check refuses a form that lacks its words. */
export function planKill(request: KillRequest): Plan {
  const id = requireId(request.id, 'a kill call')
  if (request.clear) return { events: [{ type: 'map:kill-cleared', id }], lines: [`cleared the kill criteria of #${id}`] }
  const form = maybeText(request.form)
  if (form === undefined) throw new Refusal('a kill call names its form: metric, manual, no-metric or revisit')
  const minSample = request.minSample === undefined || request.minSample === '' ? 0 : Number(request.minSample)
  const fallback = maybeText(request.fallback) === undefined ? '' : requireId(request.fallback, 'a fallback')
  return {
    events: [
      {
        type: 'map:kill-added',
        id,
        form,
        source: text(request.source),
        metric: text(request.metric),
        threshold: text(request.threshold),
        window: text(request.window),
        minSample,
        text: text(request.text),
        reason: text(request.reason),
        reviewDate: text(request.reviewDate),
        fallback,
      },
    ],
    lines: [`added a ${form} kill criterion to #${id}`],
  }
}

export function planKillState(request: KillStateRequest): Plan {
  const id = requireId(request.id, 'a kill-state call')
  const n = typeof request.n === 'number' ? request.n : Number(request.n)
  return {
    events: [{ type: 'map:kill-state-set', id, n, state: request.state, detail: text(request.detail) }],
    lines: [`kill criterion ${request.n} of #${id} is ${request.state}`],
  }
}
