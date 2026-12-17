import type { NodeAdded } from '../events.ts'
import type { FoldRegistry, WriteCheck } from '../fold-registry.ts'
import { outRefusal, removalHolding } from '../removal.ts'
import { appendNode, NODE_KINDS, newNode, oneOf, WHO } from '../state.ts'

const ID = /^[A-Za-z0-9][A-Za-z0-9:_-]*$/

const check: WriteCheck<NodeAdded> = (state, event) => {
  const { id, kind, parent } = event
  if (typeof id !== 'string' || !ID.test(id))
    return `an id is letters, digits, colons, underscores and hyphens, and starts with a letter or a digit: ${JSON.stringify(id)} is not one`
  if (state.removed.has(id))
    return `#${id} is a removed node and its id stays taken: restore it with werk restore ${removalHolding(state, id)?.id ?? id}`
  const old = state.cards.get(id)
  if (old?.ghost) return `#${id} is already proposed: a ghost's words are frozen, so discard it and propose it again`
  if (old) return `#${id} is already in the map: an id is added once`
  if (kind === 'excerpt') return 'an excerpt is made only by werk quote, from the words of a conversation: a node is a card, an option or a source'
  if (!oneOf(NODE_KINDS, kind)) return `a node is a card, an option or a source, not ${JSON.stringify(kind)}`
  if (typeof event.title !== 'string' || event.title.trim() === '') return 'a node needs a title'
  const status = event.status ?? 'open'
  if (status === 'decided') return 'a card reaches decided only through the decide check, so it is never added decided: add it open or proto'
  if (status !== 'open' && status !== 'proto') return `a new card is open or proto, not ${JSON.stringify(status)}`
  if (event.who != null && !oneOf(WHO, event.who)) return `who decides is you, me or prototype, not ${JSON.stringify(event.who)}`

  if (kind !== 'card')
    return parent == null ? undefined : `${kind === 'option' ? 'an option' : 'a source'} takes no parent: it belongs to a card through a link`
  if (typeof parent !== 'string') return 'a card sits under a parent'
  const out = outRefusal(state, parent)
  if (out) return out
  const above = state.cards.get(parent)
  if (!above) return `no card #${parent} to put the card under`
  if (above.kind !== 'card')
    return `#${parent} is ${above.kind === 'option' ? 'an option' : above.kind === 'excerpt' ? 'an excerpt' : 'a source'}, not a card: only a card has children`
  return undefined
}

/** Every node enters as a ghost: in the log and drawn, in no count, with its words frozen. */
export function registerNodeAdded(registry: FoldRegistry): void {
  registry.register<NodeAdded>(
    'map:node-added',
    (state, event) => {
      state.cards.set(
        event.id,
        newNode(event.id, {
          kind: event.kind,
          title: event.title,
          why: event.why ?? '',
          body: event.body ?? '',
          status: event.status ?? 'open',
          who: event.who ?? null,
          parent: event.kind === 'card' ? event.parent : null,
          ghost: true,
          whyNot: event.whyNot ?? '',
          url: event.url ?? '',
          finding: event.finding ?? '',
          noBasis: event.noBasis ?? '',
          unchallenged: event.unchallenged ?? '',
        }),
      )
      appendNode(state, event.id)
      state.parentLines.set(event.id, state.line)
      // A proposal of an id that has a thread is the marker: the notes above it were about the earlier words.
      for (const note of state.notes) if (note.id === event.id) note.earlier = true
    },
    check,
  )
}
