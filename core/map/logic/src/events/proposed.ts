import { formatAtRisk, checkOps } from '../ops.ts'
import type { Proposed } from '../events.ts'
import type { FoldRegistry, WriteCheck } from '../fold-registry.ts'
import { outRefusal } from '../removal.ts'
import { oneOf, WHO, type MapState } from '../state.ts'
import { isHeld } from '../tree.ts'
import { parseOps } from '../ops.ts'

const FIELDS = ['title', 'why', 'ops', 'who', 'noBasis', 'unchallenged', 'reasons'] as const

/** The cards that a card depends on through live links, for the refusal of a reason that names a stranger. */
export function targetsOf(state: MapState, id: string): string[] {
  return state.links.filter((link) => link.type === 'depends_on' && link.from === id && !isHeld(state, link)).map((link) => link.to)
}

const listTargets = (state: MapState, id: string) => {
  const targets = targetsOf(state, id)
  return targets.length === 0 ? `#${id} has no depends_on link` : `#${id} depends on ${targets.map((to) => `#${to}`).join(', ')}`
}

/** What a list of new link reasons is refused for, or undefined. The refusal prints the card's targets. */
export function reasonsProblem(state: MapState, id: string, reasons: unknown): string | undefined {
  if (!Array.isArray(reasons)) return 'the link reasons are a list of {to, why}'
  const targets = targetsOf(state, id)
  for (const reason of reasons as { to?: unknown; why?: unknown }[]) {
    if (typeof reason?.to !== 'string' || !targets.includes(reason.to))
      return `#${id} has no depends_on link to ${JSON.stringify(reason?.to)}: ${listTargets(state, id)}`
    if (typeof reason.why !== 'string' || reason.why.trim() === '')
      return `the new reason for #${id} -> #${reason.to} is empty: say in one sentence what #${id} takes from #${reason.to}`
  }
  return undefined
}

const check: WriteCheck<Proposed> = (state, event) => {
  const { id } = event
  const out = outRefusal(state, id)
  if (out) return out
  const card = state.cards.get(id)
  if (!card) return `no node #${id} in the map`
  if (card.kind !== 'card')
    return `#${id} is ${card.kind === 'option' ? 'an option' : card.kind === 'source' ? 'a source' : 'an excerpt'}: its words do not change`
  if (card.ghost) return `#${id} is a ghost and its words are frozen: discard it with werk discard ${id}, then propose it again`
  if (card.pending) return `#${id} already has a pending change: the person accepts it or discards it first`
  if (FIELDS.every((name) => event[name] === undefined))
    return 'a proposal changes something: the title, the why, the body as ops, who decides, a waiver or a link reason'
  if (event.title !== undefined && (typeof event.title !== 'string' || event.title.trim() === '')) return 'a card needs a title'
  if (event.why !== undefined && typeof event.why !== 'string') return 'the why is text'
  if (event.who !== undefined && !oneOf(WHO, event.who)) return `who decides is you, me or prototype, not ${JSON.stringify(event.who)}`
  for (const [name, flag] of [
    ['noBasis', '--no-basis'],
    ['unchallenged', '--unchallenged'],
  ] as const) {
    const value = event[name]
    if (value !== undefined && (typeof value !== 'string' || value.trim() === ''))
      return `a waiver needs its reason as the value, so the form that works is: werk propose ${id} ${flag} "<the reason in words>"`
  }
  if (event.ops !== undefined) {
    const parsed = parseOps(event.ops)
    if (!parsed.ok) return parsed.error
    const checked = checkOps(card.body, parsed.ops)
    if (!checked.ok) return formatAtRisk(id, checked.atRisk)
  }
  return event.reasons === undefined ? undefined : reasonsProblem(state, id, event.reasons)
}

/** A proposal stages one pending change of words on a real card. The accept commits it. */
export function registerProposed(registry: FoldRegistry): void {
  registry.register<Proposed>(
    'map:proposed',
    (state, event) => {
      const card = state.cards.get(event.id)
      if (!card) return
      const checked = event.ops === undefined ? undefined : checkOps(card.body, event.ops)
      card.pending = {
        kind: 'words',
        title: event.title,
        why: event.why,
        ops: event.ops,
        body: checked?.ok ? checked.body : undefined,
        who: event.who,
        noBasis: event.noBasis,
        unchallenged: event.unchallenged,
        reasons: event.reasons ?? [],
      }
    },
    check,
  )
}
