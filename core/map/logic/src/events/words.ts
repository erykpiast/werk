import { outRefusal } from '../removal.ts'
import type { MapState } from '../state.ts'

/**
 * The rule that keeps a node's words or settings from changing, or undefined when the change may go on.
 * A ghost's words are frozen, but who decides and a waiver still change on a ghost.
 */
export function changeRefusal(state: MapState, id: string, change: 'words' | 'settings'): string | undefined {
  const out = outRefusal(state, id)
  if (out) return out
  const node = state.cards.get(id)
  if (!node) return `no node #${id} in the map`
  if (node.kind === 'excerpt') return `#${id} is an excerpt: its words are exact words of a conversation and never change`
  if (node.kind !== 'card')
    return `#${id} is ${node.kind === 'option' ? 'an option' : 'a source'}: its words do not change, so discard it and propose it again`
  if (node.ghost && change === 'words') return `#${id} is a ghost and its words are frozen: discard it with werk discard ${id}, then propose it again`
  if (node.pending?.kind === 'words') return `#${id} has a pending change: the person accepts it or discards it first`
  if (node.status === 'decided')
    return `#${id} is decided and frozen: a change to it is a proposal that the person accepts, so stage it with werk propose ${id} (--title, --why, --ops, --who, --depends-why)`
  return undefined
}
