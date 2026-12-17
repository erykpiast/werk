import type { HeldLine } from '@werk/board'
import { heldDigestLines } from './heldout.ts'
import { type ReviewDigest, reviewLines } from './run-review.ts'

export interface DigestTicket {
  id: string
  title: string
  column: string
  reason: string
  passes: number
  /** Dollars the builds of the ticket cost. */
  cost: number
  /** The held-out steps of the ticket, each as its latest pass left it (#val-heldout-own). */
  held?: HeldLine[]
}

export interface DigestInput {
  run: string
  subtree: string
  tickets: DigestTicket[]
  /** The cards that the run's decisions became, each with its rule (#build-decision-card). */
  proposed?: { id: string; rule: string }[]
  /** What the run review did to the proposed cards. Absent when no review ran (#build-run-review). */
  review?: ReviewDigest
}

/** One section of the digest. A section that has nothing to say returns no lines and is left out. */
export interface DigestSection {
  name: string
  title: string
  /** Sections print in rank order, lowest first. */
  rank: number
  lines(input: DigestInput): string[]
}

export interface DigestRegistry {
  register(section: DigestSection): void
  list(): DigestSection[]
}

export function createDigestRegistry(): DigestRegistry {
  const sections = new Map<string, DigestSection>()
  return {
    register: (section) => void sections.set(section.name, section),
    list: () => [...sections.values()].sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name)),
  }
}

const dollars = (usd: number) => `$${usd.toFixed(2)}`
const passes = (n: number) => (n === 1 ? '1 pass' : `${n} passes`)

/** The merged tickets, with their passes and cost (#build-run-digest). */
export const mergedSection: DigestSection = {
  name: 'merged',
  title: 'Merged tickets',
  rank: 40,
  lines: ({ tickets }) => tickets.filter((t) => t.column === 'done').map((t) => `- ${t.id} ${t.title}: ${passes(t.passes)}, ${dollars(t.cost)}`),
}

/** The tickets that did not merge, with where each one stopped. */
export const notBuiltSection: DigestSection = {
  name: 'not-built',
  title: 'Tickets not built',
  rank: 50,
  lines: ({ tickets }) =>
    tickets.filter((t) => t.column !== 'done').map((t) => `- ${t.id} ${t.title}: ${t.column}${t.reason ? `, ${t.reason}` : ''}`),
}

/** The held-out steps that ended red, not run, or out of the gate, ticket by ticket. A green step is no line (#val-heldout-own). */
export const heldOutSection: DigestSection = {
  name: 'held-out',
  title: 'Held-out steps that are not green',
  rank: 30,
  lines: ({ tickets }) => tickets.flatMap((ticket) => heldDigestLines(ticket.id, ticket.held ?? [])),
}

/**
 * The cards the run proposed, in thematic groups with one sentence each when a review reworked them, and one line each when none did (#build-run-review).
 * The review's own writes are listed beside the groups, so a discard and a new proposal show whatever the report says.
 */
export const proposedCardsSection: DigestSection = {
  name: 'proposed-cards',
  title: 'Cards the run proposed',
  rank: 20,
  lines: ({ proposed, review }) => {
    const lines = review ? reviewLines(review) : []
    if (lines.length > 0) return lines
    return (proposed ?? []).map((card) => `- #${card.id}: ${card.rule}`)
  },
}

/** The registry that this build fills: the sections a run digest holds so far. A later feature registers its own section here. */
export const digestSections: DigestRegistry = createDigestRegistry()
digestSections.register(proposedCardsSection)
digestSections.register(heldOutSection)
digestSections.register(mergedSection)
digestSections.register(notBuiltSection)

/** The digest text of a run: a heading, then each section that has lines, in rank order. */
export function buildDigest(input: DigestInput, registry: DigestRegistry = digestSections): string {
  const out = [`# Run ${input.run} over ${input.subtree}`]
  for (const section of registry.list()) {
    const lines = section.lines(input)
    if (lines.length > 0) out.push('', `## ${section.title}`, ...lines)
  }
  return `${out.join('\n')}\n`
}
