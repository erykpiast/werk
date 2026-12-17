import type { LogEvent } from './events.ts'
import type { MapState } from './state.ts'

/** A fold rule changes the state for one event type. */
export type FoldRule<E extends LogEvent = LogEvent> = (state: MapState, event: E) => void

export interface FoldRegistry {
  register<E extends LogEvent>(type: E['type'], rule: FoldRule<E>): void
  rule(type: string): FoldRule | undefined
  types(): string[]
}

export function createFoldRegistry(): FoldRegistry {
  const rules = new Map<string, FoldRule>()
  return {
    register(type, rule) {
      if (rules.has(type)) throw new Error(`a fold rule for ${type} is already registered`)
      rules.set(type, rule as FoldRule)
    },
    rule: (type) => rules.get(type),
    types: () => [...rules.keys()],
  }
}
