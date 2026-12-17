import type { LogEvent } from './events.ts'
import type { FoldRegistry, FoldRule } from './fold-registry.ts'
import { Refusal } from './refusal.ts'
import { emptyMap, type MapState } from './state.ts'

/** The type that the log store gives a line it cannot read as an event. */
export const UNREADABLE_TYPE = 'store:unreadable'

/** Checks one event and applies it. Returns the rule it breaks, or undefined when it applied. A rule that throws on a malformed event is a broken rule too. */
function tryApply(state: MapState, event: LogEvent, rule: FoldRule, registry: FoldRegistry): string | undefined {
  try {
    const refusal = registry.check(event.type)?.(state, event)
    if (refusal !== undefined) return refusal
    rule(state, event)
    return undefined
  } catch (error) {
    return `the event is malformed: ${(error as Error).message}`
  }
}

/**
 * Folds the whole log, first event to last. A line that breaks a rule is set aside with its line number,
 * and the lines after it still fold. A line with no rule for its type is counted and passed over.
 */
export function foldEvents(events: Iterable<LogEvent>, registry: FoldRegistry): MapState {
  const state = emptyMap()
  let line = 0
  for (const event of events) {
    line++
    state.line = line
    if (event.type === UNREADABLE_TYPE) {
      state.setAside.push({ line, rule: String(event.error ?? 'the line is not an event') })
      continue
    }
    const rule = registry.rule(event.type)
    if (!rule) {
      state.passedOver++
      continue
    }
    const broken = tryApply(state, event, rule, registry)
    if (broken !== undefined) state.setAside.push({ line, rule: broken })
  }
  return state
}

/** Checks each new event against the state, then applies it, so the next one sees the result. The first broken rule refuses the whole write. */
export function applyChecked(state: MapState, events: LogEvent[], registry: FoldRegistry): void {
  for (const event of events) {
    // The event takes the next position of the log, so what it records is ordered after every event before it.
    state.line++
    const rule = registry.rule(event.type)
    if (!rule) throw new Refusal(`no rule folds the event type ${event.type}`)
    const broken = tryApply(state, event, rule, registry)
    if (broken !== undefined) throw new Refusal(broken)
  }
}
