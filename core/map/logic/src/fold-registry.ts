import type { LogEvent } from './events.ts'
import type { MapState } from './state.ts'

/** A fold rule changes the state for one event type. */
export type FoldRule<E extends LogEvent = LogEvent> = (state: MapState, event: E) => void

/** A write check names the rule that the event breaks in the current state, or says nothing. */
export type WriteCheck<E extends LogEvent = LogEvent> = (state: MapState, event: E) => string | undefined

export interface FoldRegistry {
  register<E extends LogEvent>(type: E['type'], rule: FoldRule<E>, check?: WriteCheck<E>): void
  rule(type: string): FoldRule | undefined
  check(type: string): WriteCheck | undefined
  types(): string[]
}

export function createFoldRegistry(): FoldRegistry {
  const rules = new Map<string, FoldRule>()
  const checks = new Map<string, WriteCheck>()
  return {
    register(type, rule, check) {
      if (rules.has(type)) throw new Error(`a fold rule for ${type} is already registered`)
      rules.set(type, rule as FoldRule)
      if (check) checks.set(type, check as WriteCheck)
    },
    rule: (type) => rules.get(type),
    check: (type) => checks.get(type),
    types: () => [...rules.keys()],
  }
}
