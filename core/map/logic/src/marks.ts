import type { Change, MapState } from './state.ts'
import { isRoot, linkKey } from './state.ts'
import { isHeld } from './tree.ts'
import { basisOf, type Marks, waitsOn } from './wait.ts'

/** Why a card is stale: the change, and the one link it passed over (#map-trace). */
export interface StaleTrace {
  /** The card that changed. */
  origin: string
  kind: Change['kind']
  why: string
  at: string
  /** The position of the change in the log. */
  line: number
  /** The link from the marked card to the changed card. */
  link: 'depends_on' | 'refines'
  /** The reason on that link, empty for a refines link. */
  linkWhy: string
}

/** Why a card is paused: the postponed card, the cards between, and the type of the last link. */
export interface PausedTrace {
  origin: string
  why: string
  at: string
  /** The cards between the postponed card and this one, nearest the origin first. */
  via: string[]
  last: 'depends_on' | 'refines'
}

/** The marks of a map, with the trace of each. A mark is derived from the state and never written. */
export interface MarkSet extends Marks {
  stale: ReadonlySet<string>
  paused: ReadonlySet<string>
  postponed: ReadonlySet<string>
  staleTraces: ReadonlyMap<string, StaleTrace[]>
  pausedTraces: ReadonlyMap<string, PausedTrace[]>
}

interface Hop {
  card: string
  type: 'depends_on' | 'refines'
}

/** The cards one hop downstream of a card through a link made before `line`: those that depend on it, then its children. */
function downstream(state: MapState, id: string, line: number): Hop[] {
  const hops: Hop[] = []
  for (const link of state.links) {
    if (link.type !== 'depends_on' || link.to !== id || isHeld(state, link)) continue
    if ((state.linkLines.get(linkKey(link)) ?? 0) < line) hops.push({ card: link.from, type: 'depends_on' })
  }
  for (const card of state.cards.values()) {
    if (card.parent === id && !card.ghost && (state.parentLines.get(card.id) ?? 0) < line) hops.push({ card: card.id, type: 'refines' })
  }
  return hops
}

/** A card that can carry a mark: a real card that is decided. A card that is open waits instead. */
const marked = (state: MapState, id: string) => {
  const card = state.cards.get(id)
  return card?.kind === 'card' && !card.ghost && card.status === 'decided' && !isRoot(id)
}

function pushTo<T>(map: Map<string, T[]>, id: string, value: T) {
  const list = map.get(id)
  if (list) list.push(value)
  else map.set(id, [value])
}

/**
 * Derives every mark from the folded state (#map-marks, #map-paused).
 * A change marks the next hop through a link made before it, until the card is reviewed. A postponement
 * pauses every card downstream at any distance through links made before it, and ends with the postponement.
 */
export function deriveMarks(state: MapState): MarkSet {
  const staleTraces = new Map<string, StaleTrace[]>()
  const pausedTraces = new Map<string, PausedTrace[]>()

  for (const change of state.changes) {
    const origin = state.cards.get(change.id)
    if (origin?.kind !== 'card' || origin.ghost) continue
    for (const hop of downstream(state, change.id, change.line)) {
      if (!marked(state, hop.card) || (state.reviews.get(hop.card) ?? 0) > change.line) continue
      const why =
        hop.type === 'depends_on' ? (state.links.find((l) => l.type === 'depends_on' && l.from === hop.card && l.to === change.id)?.why ?? '') : ''
      pushTo(staleTraces, hop.card, {
        origin: change.id,
        kind: change.kind,
        why: change.why,
        at: change.at,
        line: change.line,
        link: hop.type,
        linkWhy: why,
      })
    }
  }

  for (const [origin, postponement] of state.postponed) {
    if (!state.cards.has(origin)) continue
    const seen = new Set([origin])
    // The path holds the cards between the origin and the card, the card included.
    let frontier: { card: string; path: string[] }[] = [{ card: origin, path: [] }]
    while (frontier.length > 0) {
      const next: typeof frontier = []
      for (const { card, path } of frontier) {
        for (const hop of downstream(state, card, postponement.line)) {
          if (seen.has(hop.card)) continue
          seen.add(hop.card)
          if (marked(state, hop.card))
            pushTo(pausedTraces, hop.card, { origin, why: postponement.why, at: postponement.at, via: path, last: hop.type })
          next.push({ card: hop.card, path: [...path, hop.card] })
        }
      }
      frontier = next
    }
  }

  const postponed = new Set([...state.postponed.keys()].filter((id) => state.cards.has(id)))
  return { stale: new Set(staleTraces.keys()), paused: new Set(pausedTraces.keys()), postponed, staleTraces, pausedTraces }
}

/** The cards that carry a mark, in fix order: a card comes after the marked cards of its basis, so none is fixed against a basis that is still wrong. */
export function fixOrder(state: MapState, ids: Iterable<string>): string[] {
  const wanted = new Set(ids)
  const ordered = [...state.order].filter((id) => wanted.has(id))
  const done = new Set<string>()
  const out: string[] = []
  const visit = (id: string, path: Set<string>) => {
    if (done.has(id) || path.has(id)) return
    path.add(id)
    for (const base of basisOf(state, id)) if (wanted.has(base)) visit(base, path)
    done.add(id)
    out.push(id)
  }
  for (const id of ordered) visit(id, new Set())
  return out
}

/** One line of the marks list: a card, the kind of its mark, and the trace of the mark. */
export interface MarkEntry {
  kind: 'stale' | 'paused' | 'waiting'
  id: string
  title: string
  /** The trace of a stale or paused mark. */
  stale?: StaleTrace
  paused?: PausedTrace
  /** The basis that a waiting card waits on. */
  waitsOn: string[]
}

/** A card and its refines subtree, ids in the order the log added them. */
function subtreeOf(state: MapState, id: string): Set<string> {
  const found = new Set<string>([id])
  for (let grew = true; grew; ) {
    grew = false
    for (const card of state.cards.values()) {
      if (card.parent !== null && found.has(card.parent) && !found.has(card.id)) {
        found.add(card.id)
        grew = true
      }
    }
  }
  return found
}

/**
 * The marks list: every stale or paused card in fix order, one entry per mark, then each waiting card with its basis.
 * With an id it covers that card and its refines subtree.
 */
export function listMarks(state: MapState, scope?: string): MarkEntry[] {
  const marks = deriveMarks(state)
  const inScope = scope === undefined ? undefined : subtreeOf(state, scope)
  const keep = (id: string) => inScope === undefined || inScope.has(id)
  const entries: MarkEntry[] = []
  const title = (id: string) => state.cards.get(id)?.title ?? ''
  for (const id of fixOrder(state, new Set([...marks.stale, ...marks.paused]))) {
    if (!keep(id)) continue
    for (const trace of marks.staleTraces.get(id) ?? []) entries.push({ kind: 'stale', id, title: title(id), stale: trace, waitsOn: [] })
    for (const trace of marks.pausedTraces.get(id) ?? []) entries.push({ kind: 'paused', id, title: title(id), paused: trace, waitsOn: [] })
  }
  for (const id of state.order) {
    const card = state.cards.get(id)
    if (!keep(id) || card?.kind !== 'card' || card.ghost || isRoot(id)) continue
    const basis = waitsOn(state, id, marks)
    if (basis.length > 0) entries.push({ kind: 'waiting', id, title: card.title, waitsOn: basis })
  }
  return entries
}

/** The cards that the latest amend of a card marked stale, in fix order: the cards a reviewer is given (#map-review-start). */
export function amendMarked(state: MapState, id: string): string[] {
  const marks = deriveMarks(state)
  const newest = Math.max(0, ...state.changes.filter((change) => change.id === id && change.kind === 'amended').map((change) => change.line))
  if (newest === 0) return []
  const marked = [...marks.stale].filter((card) => (marks.staleTraces.get(card) ?? []).some((trace) => trace.origin === id && trace.line === newest))
  return fixOrder(state, marked)
}

/** The marks of one card, for its page. */
export function marksOf(state: MapState, id: string): { stale: StaleTrace[]; paused: PausedTrace[]; postponed: boolean } {
  const marks = deriveMarks(state)
  return { stale: marks.staleTraces.get(id) ?? [], paused: marks.pausedTraces.get(id) ?? [], postponed: marks.postponed.has(id) }
}

/**
 * What a confirm of a stale card is refused for, or undefined when it passes (#map-review-confirm).
 * The list must name every depends_on target whose link is older than the newest stale mark. A name that is no target of the card is refused too.
 * The basis must hold. The refusal prints the confirm again with the full list.
 */
export function confirmProblem(state: MapState, id: string, confirm: readonly string[], marks: MarkSet = deriveMarks(state)): string | undefined {
  const traces = marks.staleTraces.get(id) ?? []
  const newest = Math.max(0, ...traces.map((trace) => trace.line))
  const targets = state.links.filter((link) => link.type === 'depends_on' && link.from === id)
  const older = targets.filter((link) => (state.linkLines.get(linkKey(link)) ?? 0) < newest)
  const problems: string[] = []
  const stranger = confirm.filter((target) => !targets.some((link) => link.to === target))
  for (const target of stranger) problems.push(`#${id} has no depends_on link to #${target}, so there is nothing to confirm about it`)
  const unread = older.filter((link) => !confirm.includes(link.to))
  for (const link of unread) problems.push(`#${id} -> #${link.to} is not confirmed: ${link.why}`)
  const broken = basisOf(state, id).filter((each) => state.cards.get(each)?.status !== 'decided' || marks.stale.has(each))
  if (broken.length > 0)
    problems.push(`the basis of #${id} does not hold: ${broken.map((each) => `#${each}`).join(', ')} must be decided and not stale first`)
  if (problems.length === 0) return undefined
  const full = older.map((link) => link.to)
  const command = `werk rederive ${id} --confirm ${[...new Set([...confirm.filter((t) => !stranger.includes(t)), ...full])].join(',')}`
  const tail = unread.length > 0 ? `\nconfirm again with every link read: ${command}` : ''
  return `#${id} cannot be confirmed:\n- ${problems.join('\n- ')}${tail}`
}
