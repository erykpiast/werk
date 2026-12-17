import type { LogEvent } from './events.ts'
import type { FoldRegistry } from './fold-registry.ts'
import { emptyMap, type MapState } from './state.ts'

/** Folds the whole log, first event to last. A line with no rule is counted and passed over. */
export function foldEvents(events: Iterable<LogEvent>, registry: FoldRegistry): MapState {
  const state = emptyMap()
  for (const event of events) {
    const rule = registry.rule(event.type)
    if (rule) rule(state, event)
    else state.passedOver++
  }
  return state
}
