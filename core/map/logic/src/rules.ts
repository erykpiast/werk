import { registerAccepted } from './events/accepted.ts'
import { registerDiscarded } from './events/discarded.ts'
import { registerEdited } from './events/edited.ts'
import { registerLinked } from './events/linked.ts'
import { registerMoved } from './events/moved.ts'
import { registerNodeAdded } from './events/node-added.ts'
import { registerRetitled } from './events/retitled.ts'
import { registerRootAdded } from './events/root-added.ts'
import { registerUnlinked } from './events/unlinked.ts'
import { createFoldRegistry, type FoldRegistry } from './fold-registry.ts'

/** The event types of the map feature. Each module owns the fold rule and the write check of its own type. */
export function registerMapRules(registry: FoldRegistry): FoldRegistry {
  for (const register of [
    registerRootAdded,
    registerNodeAdded,
    registerLinked,
    registerUnlinked,
    registerMoved,
    registerRetitled,
    registerEdited,
    registerAccepted,
    registerDiscarded,
  ]) {
    register(registry)
  }
  return registry
}

export function createMapRegistry(): FoldRegistry {
  return registerMapRules(createFoldRegistry())
}
