/**
 * The shape of a plan: how deep its chains of blocked_by go, and how many tickets wait on one.
 * See #plan-shape.
 *
 * Every plan of runs 3 to 5 had one root and chains 15 to 17 tickets deep, so one ticket that
 * could not go green held up to 28 others. A shallow plan lets the tickets that do not need a
 * stuck one go on. Pure: it reads ticket numbers and their blockers.
 */

export type ShapeTicket = { num: number; blockedBy: number[] }

export type PlanShape = {
  count: number
  /** The longest chain of blocked_by, as ticket numbers from the root. */
  longest: number[]
  /** The ticket below a root that the most other tickets wait on, directly or through others,
   *  and how many. */
  widest?: { num: number; waiting: number }
}

/** The most tickets one chain of blocked_by may hold. */
export const MAX_DEPTH = 6
/** From this many tickets on, no ticket may hold back more than half of the others. */
export const MIN_TICKETS_FOR_FANOUT = 8

export function planShape(tickets: ShapeTicket[]): PlanShape {
  const byNum = new Map(tickets.map((t) => [t.num, t]))
  const chain = new Map<number, number[]>()
  const chainOf = (num: number, seen: Set<number> = new Set()): number[] => {
    const hit = chain.get(num)
    if (hit) return hit
    // A cycle is another check's finding; here it ends the chain.
    if (seen.has(num)) return []
    seen.add(num)
    const t = byNum.get(num)
    const before = (t?.blockedBy ?? []).filter((b) => byNum.has(b)).map((b) => chainOf(b, seen))
    const best = before.reduce<number[]>((a, b) => (b.length > a.length ? b : a), [])
    const out = [...best, num]
    chain.set(num, out)
    return out
  }
  const longest = tickets.map((t) => chainOf(t.num)).reduce<number[]>((a, b) => (b.length > a.length ? b : a), [])
  const waitingOn = (num: number): number => {
    const out = new Set<number>()
    const visit = (of: number) => {
      for (const t of tickets) {
        if (!t.blockedBy.includes(of) || out.has(t.num)) continue
        out.add(t.num)
        visit(t.num)
      }
    }
    visit(num)
    return out.size
  }
  // A root — a ticket that waits on none — is the scaffold every path needs in a new project, so
  // only a ticket in the middle of a chain counts as a bottleneck.
  const widest = tickets
    .filter((t) => t.blockedBy.some((b) => byNum.has(b)))
    .map((t) => ({ num: t.num, waiting: waitingOn(t.num) }))
    .reduce<PlanShape['widest']>((a, b) => (!a || b.waiting > a.waiting ? b : a), undefined)
  return { count: tickets.length, longest, ...(widest?.waiting ? { widest } : {}) }
}

/** What is wrong with the shape, in words the ticket writer can act on. Empty when it is fine. */
export function shapeProblems(s: PlanShape): string[] {
  const out: string[] = []
  const nn = (n: number) => String(n).padStart(2, '0')
  if (s.longest.length > MAX_DEPTH)
    out.push(
      `The longest chain of blocked_by holds ${s.longest.length} tickets (${s.longest.map(nn).join(' -> ')}); at most ${MAX_DEPTH} may follow one another.`,
    )
  if (s.count >= MIN_TICKETS_FOR_FANOUT && s.widest && s.widest.waiting * 2 > s.count - 1) {
    out.push(
      `${s.widest.waiting} of the other ${s.count - 1} tickets wait on ticket ${nn(s.widest.num)}; no ticket may hold back more than half of the others.`,
    )
  }
  return out
}

/** The feedback round's text: the problems, and what to change. */
export function shapeFeedback(problems: string[]): string {
  return `## The plan's shape must change

The tickets you wrote fail the checks below. A ticket file that fails its own check never reaches the board, so every ticket that waits on it waits for ever. A ticket that cannot go green holds back every ticket that waits on it, directly or through others.

${problems.map((p) => `- ${p}`).join('\n')}

Rewrite the tickets in place until every check passes, so that independent user paths do not wait on each other. A ticket lists in blocked_by only the tickets whose code it cannot be built without. Split a broad foundation ticket, or one that is too long, into the small parts each path needs. Keep every story delivered and every card cited. Keep the answers file, and add to it any decision you make now.`
}
