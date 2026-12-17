import { type Failure, SET_LABEL, type Ticket } from './types.ts'

function setFailure(check: string, field: string, message: string, blocks: string[] = []): Failure {
  return { file: SET_LABEL, check, field, message, blocks }
}

/** Cards cited: every card of the list is cited by a passing ticket. One failure lists each uncited card and names no ticket (#plan-ticket-set-checks). */
export function checkCardsCited(tickets: Ticket[], cards: string[]): Failure[] {
  const cited = new Set(tickets.flatMap((ticket) => ticket.cites))
  const missing = [...new Set(cards)].filter((card) => !cited.has(card))
  return missing.length === 0 ? [] : [setFailure('cards-cited', 'cites', `no ticket cites: ${missing.join(', ')}`)]
}

/** Stories delivered: every story of the spec is listed by a passing ticket, and no ticket lists a story the spec lacks. Names no ticket to block. */
export function checkStoriesDelivered(tickets: Ticket[], spec: number[]): Failure[] {
  const have = new Set(spec)
  const delivered = new Set(tickets.flatMap((ticket) => ticket.stories))
  const failures: Failure[] = []
  for (const story of [...have].sort((a, b) => a - b)) {
    if (!delivered.has(story)) failures.push(setFailure('stories-delivered', 'stories', `no ticket delivers story ${story}`))
  }
  for (const ticket of tickets) {
    for (const story of ticket.stories) {
      if (!have.has(story)) failures.push(setFailure('stories-delivered', 'stories', `${ticket.file} lists story ${story}, which the spec lacks`))
    }
  }
  return failures
}

/** The groups of tickets that wait on each other: a group of two or more, or a ticket that names itself. Tarjan's strongly connected components. */
function cycles(tickets: Ticket[]): Ticket[][] {
  const byNumber = new Map(tickets.map((ticket) => [ticket.number, ticket]))
  const index = new Map<Ticket, number>()
  const low = new Map<Ticket, number>()
  const stack: Ticket[] = []
  const onStack = new Set<Ticket>()
  const found: Ticket[][] = []
  let counter = 0

  const visit = (ticket: Ticket) => {
    index.set(ticket, counter)
    low.set(ticket, counter)
    counter++
    stack.push(ticket)
    onStack.add(ticket)
    for (const number of ticket.blockedBy) {
      const next = byNumber.get(number)
      if (!next) continue
      if (!index.has(next)) {
        visit(next)
        low.set(ticket, Math.min(low.get(ticket) as number, low.get(next) as number))
      } else if (onStack.has(next)) {
        low.set(ticket, Math.min(low.get(ticket) as number, index.get(next) as number))
      }
    }
    if (low.get(ticket) !== index.get(ticket)) return
    const group: Ticket[] = []
    for (let top = stack.pop() as Ticket; ; top = stack.pop() as Ticket) {
      onStack.delete(top)
      group.push(top)
      if (top === ticket) break
    }
    if (group.length > 1 || ticket.blockedBy.includes(ticket.number)) found.push(group)
  }

  for (const ticket of tickets) if (!index.has(ticket)) visit(ticket)
  return found
}

/**
 * Blocked_by: every blocker is a ticket of the set or an archived ticket's number, and the graph has no cycle. A failure names only the ticket
 * with a missing blocker and the tickets on a cycle, never the ticket that should be waited for (#plan-ticket-set-checks).
 */
export function checkBlockedBy(tickets: Ticket[], archived: number[]): Failure[] {
  const known = new Set([...tickets.map((ticket) => ticket.number), ...archived])
  const failures: Failure[] = []
  for (const ticket of tickets) {
    const missing = ticket.blockedBy.filter((number) => !known.has(number))
    if (missing.length > 0) {
      failures.push(
        setFailure('blocked-by', 'blocked_by', `${ticket.file} is blocked by ${missing.join(', ')}, which is not a ticket of the set`, [ticket.file]),
      )
    }
  }
  for (const group of cycles(tickets)) {
    const files = group.map((ticket) => ticket.file).sort()
    failures.push(setFailure('blocked-by', 'blocked_by', `cycle of ${files.length}: ${files.join(', ')}`, files))
  }
  return failures
}
