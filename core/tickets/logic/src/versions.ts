/** One line of the decision log, as far as the versions read it. */
export type VersionEvent = { type: string; [field: string]: unknown }

/** One change that counts for a card, at its position in the decision log (counting from 1). */
export interface CardChange {
  line: number
  card: string
  /** Plain words for the kind of change, as a ticket's block reason prints it. */
  kind: string
}

const text = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined)

/**
 * Every change that counts, in log order. A change counts when it can change what a ticket must build: a new title, why or body,
 * a status change such as a reopen, a removal, a stale mark, or a depends_on link added or removed. A note and a move do not (#plan-ticket-watch).
 * A stale mark is derived from the links at the time of a change, so the scan keeps the depends_on links and the parents it has seen.
 */
export function cardChanges(events: Iterable<VersionEvent>): CardChange[] {
  const changes: CardChange[] = []
  const deps = new Map<string, Set<string>>()
  const parents = new Map<string, string>()
  const ghosts = new Set<string>()
  let line = 0

  const add = (card: string | undefined, kind: string) => {
    if (card !== undefined) changes.push({ line, card, kind })
  }
  /** The next hop of a change: the cards that depend on it, and its children. */
  const mark = (origin: string) => {
    for (const [from, targets] of deps) if (targets.has(origin)) add(from, `marked stale by #${origin}`)
    for (const [child, parent] of parents) if (parent === origin) add(child, `marked stale by #${origin}`)
  }

  for (const event of events) {
    line++
    const id = text(event.id)
    switch (event.type) {
      case 'map:node-added': {
        if (id !== undefined) ghosts.add(id)
        const parent = text(event.parent)
        if (id !== undefined && parent !== undefined) parents.set(id, parent)
        break
      }
      case 'map:moved': {
        const parent = text(event.parent)
        if (id !== undefined && parent !== undefined) parents.set(id, parent)
        break
      }
      case 'map:retitled':
        add(id, 'retitled')
        break
      case 'map:status-set':
        add(id, 'status changed')
        break
      case 'map:removed':
        add(id, 'removed')
        break
      case 'map:restored':
        add(id, 'restored')
        break
      case 'map:edited':
        if (event.body !== undefined || event.why !== undefined) add(id, 'words edited')
        break
      case 'map:reopened': {
        const reason = text(event.reason)
        add(id, `reopened as ${reason ?? 'open'}`)
        if (id !== undefined && (reason === 'invalidated' || reason === 'rejected')) mark(id)
        break
      }
      case 'map:accepted':
        // The accept of a new card makes it real and changes nothing it was cited for; the accept of a pending change is an amend.
        if (id !== undefined && ghosts.delete(id)) break
        add(id, 'amended')
        if (id !== undefined) mark(id)
        break
      case 'map:linked':
      case 'map:unlinked': {
        const from = text(event.from)
        const to = text(event.to)
        if (event.link !== 'depends_on' || from === undefined || to === undefined) break
        const added = event.type === 'map:linked'
        add(from, added ? 'depends_on link added' : 'depends_on link removed')
        const targets = deps.get(from) ?? new Set<string>()
        if (added) targets.add(to)
        else targets.delete(to)
        deps.set(from, targets)
        break
      }
    }
  }
  return changes
}

/**
 * The version of each card: the position in the decision log, counting from 1, of its latest change that counts, and 0 when none does (#plan-ticket-watch).
 */
export function cardVersions(events: Iterable<VersionEvent>, cards: string[]): Record<string, number> {
  const versions: Record<string, number> = Object.fromEntries(cards.map((card) => [card, 0]))
  for (const { card, line } of cardChanges(events)) if (Object.hasOwn(versions, card)) versions[card] = line
  return versions
}
