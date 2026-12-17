/** One line of the decision log, as far as the versions read it. */
export type VersionEvent = { type: string; [field: string]: unknown }

/** The card that a change counts for, or undefined when the change does not count. */
function counted(event: VersionEvent): string | undefined {
  switch (event.type) {
    case 'map:retitled':
    case 'map:status-set':
    case 'map:removed':
    case 'map:restored':
      return typeof event.id === 'string' ? event.id : undefined
    case 'map:edited':
      return typeof event.id === 'string' && (event.body !== undefined || event.why !== undefined) ? event.id : undefined
    case 'map:linked':
    case 'map:unlinked':
      return event.link === 'depends_on' && typeof event.from === 'string' ? event.from : undefined
    default:
      return undefined
  }
}

/**
 * The version of each card: the position in the decision log, counting from 1, of its latest change that counts, and 0 when none does.
 * A new title, why or body, a status change, a removal, and a depends_on link added or removed count; a note and a move do not (#plan-ticket-watch).
 */
export function cardVersions(events: Iterable<VersionEvent>, cards: string[]): Record<string, number> {
  const wanted = new Set(cards)
  const versions: Record<string, number> = Object.fromEntries(cards.map((card) => [card, 0]))
  let line = 0
  for (const event of events) {
    line++
    const card = counted(event)
    if (card !== undefined && wanted.has(card)) versions[card] = line
  }
  return versions
}
