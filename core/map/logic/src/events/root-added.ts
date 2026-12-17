import type { RootAdded } from '../events.ts'
import type { FoldRegistry } from '../fold-registry.ts'
import { appendNode, newNode } from '../state.ts'

/** A root card is decided from the moment the map is created. */
export function registerRootAdded(registry: FoldRegistry): void {
  registry.register<RootAdded>('map:root-added', (state, event) => {
    state.cards.set(event.id, newNode(event.id, { title: event.title, why: event.why ?? '', status: 'decided' }))
    appendNode(state, event.id)
  })
}
