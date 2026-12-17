import type { Linked } from '../events.ts'
import type { FoldRegistry, WriteCheck } from '../fold-registry.ts'
import { outRefusal } from '../removal.ts'
import { isRoot, LINK_TYPES, linkKey, oneOf } from '../state.ts'
import { dropLineageLinks, findLink, inLineage, isAncestor, isHeld } from '../tree.ts'

const check: WriteCheck<Linked> = (state, event) => {
  const { from, to, link, why } = event
  const out = outRefusal(state, from, to)
  if (out) return out
  const a = state.cards.get(from)
  const b = state.cards.get(to)
  if (!a) return `no node #${from} in the map`
  if (!b) return `no node #${to} in the map`
  if (!oneOf(LINK_TYPES, link)) return `a link is refines, depends_on, supported_by or alternative_to, not ${JSON.stringify(link)}`
  if (a.kind === 'option' && link !== 'alternative_to')
    return `an option has exactly one link, alternative_to, to the card it was weighed against: #${from} cannot take ${link}`

  if (link === 'alternative_to') {
    if (a.kind !== 'option' || b.kind !== 'card') return 'alternative_to runs from an option to a card'
    const other = state.links.find((l) => l.type === 'alternative_to' && l.from === from && l.to !== to)
    return other ? `#${from} is already an option of #${other.to}: an option belongs to one card` : undefined
  }
  if (link === 'supported_by') return a.kind === 'card' && b.kind === 'source' ? undefined : 'supported_by runs from a card to a source'
  if (a.kind !== 'card' || b.kind !== 'card') return `${link} runs from a card to a card`

  if (link === 'depends_on') {
    if (typeof why !== 'string' || why.trim() === '')
      return 'a depends_on link needs a why: say in one sentence what the card takes from the other card'
    if (from === to) return `#${from} cannot depend on itself`
    if (inLineage(state, from, to)) {
      const relation = isAncestor(state, to, from) ? 'an ancestor' : 'a descendant'
      return `#${to} is ${relation} of #${from}: a depends_on link to its own ancestor or descendant repeats what the tree says, so link a card in another branch`
    }
    const old = findLink(state, from, to, 'depends_on')
    if (old && old.why !== why && !isHeld(state, old))
      return `#${from} already depends on #${to}: a new reason on a real card is a proposal that the person accepts, so run werk propose ${from} --depends-why ${to}="<the new reason>"`
    return undefined
  }

  // refines
  if (from === to || isAncestor(state, from, to)) return `#${to} sits below #${from}: the link would close a loop`
  if (!a.ghost && b.ghost) return `#${from} is real and #${to} is a ghost: a real card never sits under a ghost, so the person accepts #${to} first`
  if (isRoot(from)) return `#${from} is a top card and has no parent`
  if (a.parent === to) return `#${from} already sits under #${to}`
  if (a.parent !== null) return `#${from} already sits under #${a.parent}: a card has one parent, so move it instead`
  return undefined
}

/** A link sets a parent (refines) or adds an edge. Linking a pair again replaces the reason. */
export function registerLinked(registry: FoldRegistry): void {
  registry.register<Linked>(
    'map:linked',
    (state, { from, to, link, why }) => {
      if (link === 'refines') {
        const child = state.cards.get(from)
        if (child) child.parent = to
        state.parentLines.set(from, state.line)
        dropLineageLinks(state)
        return
      }
      const old = findLink(state, from, to, link)
      if (old) old.why = why ?? ''
      else {
        state.links.push({ from, to, type: link, why: why ?? '' })
        state.linkLines.set(linkKey({ from, to, type: link }), state.line)
      }
    },
    check,
  )
}
