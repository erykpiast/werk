import { registerAccepted } from './events/accepted.ts'
import { registerDiscarded } from './events/discarded.ts'
import { registerEdited } from './events/edited.ts'
import { registerExcerptQuoted } from './events/excerpt-quoted.ts'
import { registerKillAdded } from './events/kill-added.ts'
import { registerKillCleared } from './events/kill-cleared.ts'
import { registerKillStateSet } from './events/kill-state-set.ts'
import { registerLinked } from './events/linked.ts'
import { registerMoved } from './events/moved.ts'
import { registerNoted } from './events/noted.ts'
import { registerNodeAdded } from './events/node-added.ts'
import { registerProposalDiscarded } from './events/proposal-discarded.ts'
import { registerProposed } from './events/proposed.ts'
import { registerRederived } from './events/rederived.ts'
import { registerRemovalDiscarded } from './events/removal-discarded.ts'
import { registerRemovalProposed } from './events/removal-proposed.ts'
import { registerRemoved } from './events/removed.ts'
import { registerReopened } from './events/reopened.ts'
import { registerRestored } from './events/restored.ts'
import { registerRetitled } from './events/retitled.ts'
import { registerRootAdded } from './events/root-added.ts'
import { registerStatusSet } from './events/status-set.ts'
import { registerUnlinked } from './events/unlinked.ts'
import { createFoldRegistry, type FoldRegistry } from './fold-registry.ts'

/** The event types of the map feature. Each module owns the fold rule and the write check of its own type. */
export function registerMapRules(registry: FoldRegistry): FoldRegistry {
  for (const register of [
    registerRootAdded,
    registerNodeAdded,
    registerNoted,
    registerExcerptQuoted,
    registerLinked,
    registerUnlinked,
    registerMoved,
    registerRetitled,
    registerEdited,
    registerAccepted,
    registerDiscarded,
    registerStatusSet,
    registerReopened,
    registerRederived,
    registerKillAdded,
    registerKillCleared,
    registerKillStateSet,
    registerProposed,
    registerProposalDiscarded,
    registerRemovalProposed,
    registerRemovalDiscarded,
    registerRemoved,
    registerRestored,
  ]) {
    register(registry)
  }
  return registry
}

export function createMapRegistry(): FoldRegistry {
  return registerMapRules(createFoldRegistry())
}
