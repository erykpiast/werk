import type { Unlinked } from '../events.ts'
import type { FoldRegistry, WriteCheck } from '../fold-registry.ts'
import { lastOptionRefusal } from '../decide.ts'
import { outRefusal } from '../removal.ts'
import { LINK_TYPES, linkKey, oneOf } from '../state.ts'
import { findLink } from '../tree.ts'

const check: WriteCheck<Unlinked> = (state, { from, to, link }) => {
  const out = outRefusal(state, from, to)
  if (out) return out
  if (!oneOf(LINK_TYPES, link)) return `a link is refines, depends_on, supported_by or alternative_to, not ${JSON.stringify(link)}`
  if (link === 'refines') return 'a refines link is the place of a card in the tree, so a card keeps its parent and only moves to another one'
  if (!findLink(state, from, to, link)) return `no ${link} link from #${from} to #${to}`
  return link === 'alternative_to' ? lastOptionRefusal(state, from) : undefined
}

/** An unlink takes one link out of the map. The log keeps it. */
export function registerUnlinked(registry: FoldRegistry): void {
  registry.register<Unlinked>(
    'map:unlinked',
    (state, { from, to, link }) => {
      state.links = state.links.filter((l) => !(l.from === from && l.to === to && l.type === link))
      state.linkLines.delete(linkKey({ from, to, type: link }))
    },
    check,
  )
}
