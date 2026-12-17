import type { KillStateSet } from '../events.ts'
import type { FoldRegistry, WriteCheck } from '../fold-registry.ts'
import { KILL_STATES, oneOf } from '../state.ts'

const check: WriteCheck<KillStateSet> = (state, { id, n, state: next }) => {
  const card = state.cards.get(id)
  if (card?.kind !== 'card') return `no card #${id} in the map`
  if (!Number.isInteger(n) || n < 1 || n > card.kills.length)
    return card.kills.length === 0 ? `#${id} has no kill criterion` : `#${id} has kill criteria 1 to ${card.kills.length}, not ${JSON.stringify(n)}`
  return oneOf(KILL_STATES, next) ? undefined : `the state of a criterion is monitored, unmonitored or fired, not ${JSON.stringify(next)}`
}

/** The state of one criterion is recorded on its own, by its number. It is free on a decided card. */
export function registerKillStateSet(registry: FoldRegistry): void {
  registry.register<KillStateSet>(
    'map:kill-state-set',
    (state, { id, n, state: next, detail }) => {
      const criterion = state.cards.get(id)?.kills[n - 1]
      if (!criterion) return
      criterion.state = next
      criterion.detail = detail ?? ''
    },
    check,
  )
}
