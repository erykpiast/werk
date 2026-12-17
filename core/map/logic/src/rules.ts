import type { RootAdded } from './events.ts'
import { createFoldRegistry, type FoldRegistry } from './fold-registry.ts'

/** A root card is decided from the moment the map is created. */
export function registerMapRules(registry: FoldRegistry): FoldRegistry {
  registry.register<RootAdded>('map:root-added', (state, event) => {
    state.cards.set(event.id, { id: event.id, kind: 'card', title: event.title, why: '', body: '', status: 'decided', parent: null })
    state.order.push(event.id)
  })
  return registry
}

export function createMapRegistry(): FoldRegistry {
  return registerMapRules(createFoldRegistry())
}
