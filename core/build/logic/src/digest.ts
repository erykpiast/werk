import type { MainCheck, Masked } from '@werk/board'

import type { HeldLine } from '@werk/board'
import { usd } from './budget.ts'
import { heldDigestLines, heldFinalLines } from './heldout.ts'
import { type ReviewDigest, reviewLines } from './run-review.ts'

export interface DigestTicket {
  id: string
  title: string
  column: string
  reason: string
  passes: number
  /** Dollars the builds of the ticket cost. */
  cost: number
  /** The tickets that block it. */
  blockedBy: string[]
  /** The tests that a base check masked on its passes (#build-baseline). */
  masked: Masked[]
  /** The held-out steps of the ticket, each as its latest pass left it (#val-heldout-own). */
  held?: HeldLine[]
  /** The held-out steps as the final run on the merged tree left them (#val-heldout-g2). */
  heldFinal?: HeldLine[]
  /** A pass took the ticket's total past the money flag line (#build-budget-money). */
  overBudget?: boolean
}

export interface DigestInput {
  run: string
  subtree: string
  tickets: DigestTicket[]
  /** The checks that ran on the main line in this run (#build-main-red). */
  mainChecks: MainCheck[]
  /** The cards that the run's decisions became, each with its rule (#build-decision-card). */
  proposed?: { id: string; rule: string }[]
  /** What the run review did to the proposed cards. Absent when no review ran (#build-run-review). */
  review?: ReviewDigest
  /** How often the arbiter started in this run, by cause. Absent means none started (#build-arbiter-count). */
  arbiter?: { gap: number; dispute: number }
  /** The questions that ended a build because the arbiter could not rank the options: only a person can answer them (#build-arbiter). */
  questions?: { ticket: string; title: string; question: string }[]
  /** The arbiter's rulings on disputed grader lines (#build-dispute). */
  rulings?: { ticket: string; item: string; ruling: string; reason: string }[]
  /** The choices that the grader found in a diff that no cited card, followed card or decision gives (#build-card-obligation). */
  advice?: { ticket: string; pass: number; gap: string }[]
  /** The run's budget in dollars, and what its builds cost when it withheld a new build. Set only for a run that stopped starting builds (#build-run-budget). */
  budget?: { limit: number; spent: number }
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

const passes = (n: number) => (n === 1 ? '1 pass' : `${n} passes`)

/** The questions that only a person can answer come first, so the person reads them before anything else (#build-arbiter, #build-run-digest). */
export const questionsSection: DigestSection = {
  name: 'questions',
  title: 'Questions only a person can answer',
  rank: 10,
  lines: ({ questions }) => (questions ?? []).map((q) => `- ${q.ticket} ${q.title}: ${q.question}`),
}

/** The arbiter's rulings on disputed grader lines. A ruling is never a card (#build-dispute). */
export const rulingsSection: DigestSection = {
  name: 'rulings',
  title: 'Rulings on disputed grader findings',
  rank: 22,
  lines: ({ rulings }) => (rulings ?? []).map((r) => `- ${r.ticket} ${r.item}: ${r.ruling}. ${r.reason}`),
}

/** The choices that no cited card, followed card or decision gives. They are advice and fail no pass (#build-card-obligation). */
export const adviceSection: DigestSection = {
  name: 'advice',
  title: 'Choices that no card or decision gives (advice)',
  rank: 24,
  lines: ({ advice }) => (advice ?? []).map((a) => `- ${a.ticket} pass ${a.pass}: ${a.gap}`),
}

/** The merged tickets, with their passes and cost (#build-run-digest). */
export const mergedSection: DigestSection = {
  name: 'merged',
  title: 'Merged tickets',
  rank: 40,
  lines: ({ tickets }) => tickets.filter((t) => t.column === 'done').map((t) => `- ${t.id} ${t.title}: ${passes(t.passes)}, ${usd(t.cost)}`),
}

/** The budget that stopped the run, named as the reason that tickets were not built (#build-run-budget). */
export const budgetSection: DigestSection = {
  name: 'budget',
  title: 'Run budget',
  rank: 45,
  lines: ({ budget }) =>
    budget
      ? [
          `- The run budget of ${usd(budget.limit)} was spent (${usd(budget.spent)}): no new build started, and every ticket not built is listed below`,
        ]
      : [],
}

/** The tickets that did not merge, with where each one stopped. */
export const notBuiltSection: DigestSection = {
  name: 'not-built',
  title: 'Tickets not built',
  rank: 50,
  lines: ({ tickets }) =>
    tickets.filter((t) => t.column !== 'done').map((t) => `- ${t.id} ${t.title}: ${t.column}${t.reason ? `, ${t.reason}` : ''}`),
}

/** Whether a ticket is parked: it stopped as stuck and waits for a person (#build-stuck-park). */
const isParked = (ticket: DigestTicket) => ticket.column === 'blocked' && ticket.reason.startsWith('stuck')

/** The tickets that wait on a ticket, directly or through others, and have not merged. */
function waitingOn(tickets: DigestTicket[], id: string): string[] {
  const waiting = new Set<string>()
  for (let grew = true; grew; ) {
    grew = false
    for (const ticket of tickets) {
      if (ticket.column === 'done' || waiting.has(ticket.id)) continue
      if (ticket.blockedBy.some((blocker) => blocker === id || waiting.has(blocker))) {
        waiting.add(ticket.id)
        grew = true
      }
    }
  }
  return tickets.filter((t) => waiting.has(t.id)).map((t) => t.id)
}

/** The parked tickets with the reason each stopped, and the tickets that wait on each (#build-stuck-park). */
export const parkedSection: DigestSection = {
  name: 'parked',
  title: 'Parked tickets',
  rank: 60,
  lines: ({ tickets }) =>
    tickets.filter(isParked).map((t) => {
      const waiting = waitingOn(tickets, t.id)
      return `- ${t.id} ${t.title}: ${t.reason}; ${waiting.length > 0 ? `waiting on it: ${waiting.join(', ')}` : 'nothing waits on it'}`
    }),
}

/** The tests that merged red because they were red on the base commit too (#build-baseline). */
export const maskedSection: DigestSection = {
  name: 'masked',
  title: 'Tests that merged red and were red on the base too',
  rank: 70,
  lines: ({ tickets }) =>
    tickets.filter((t) => t.column === 'done').flatMap((t) => t.masked.map((m) => `- ${t.id} make ${m.check}: ${m.tests.join('; ')}`)),
}

const ratio = (checks: MainCheck[], seen?: MainCheck['seen']) => {
  const own = seen ? checks.filter((c) => c.seen === seen) : checks
  return `${own.filter((c) => c.red).length} of ${own.length}`
}

/** How often the main line was red, by where it was seen. A run with no red check prints zero (#build-main-red). */
export const measuresSection: DigestSection = {
  name: 'measures',
  title: 'Measures',
  rank: 80,
  lines: ({ mainChecks, tickets, arbiter }) => {
    const over = tickets.filter((t) => t.overBudget)
    const { gap, dispute } = arbiter ?? { gap: 0, dispute: 0 }
    return [
      `main line red: ${ratio(mainChecks)} checks (base ${ratio(mainChecks, 'base')}, held-out ${ratio(mainChecks, 'held-out')})`,
      `arbiter: ${gap + dispute} starts (gap ${gap}, dispute ${dispute})`,
      `tickets over the money flag line: ${over.length}, ${over.filter((t) => t.column === 'done').length} of them went green`,
    ]
  },
}

/** The held-out steps that ended red, not run, or out of the gate, ticket by ticket. A green step is no line (#val-heldout-own). */
export const heldOutSection: DigestSection = {
  name: 'held-out',
  title: 'Held-out steps that are not green',
  rank: 30,
  lines: ({ tickets }) => tickets.flatMap((ticket) => heldDigestLines(ticket.id, ticket.held ?? [])),
}

/** The steps that were red in the final held-out run on the merged tree. G2 does not wait for them (#val-heldout-g2). */
export const heldFinalRedSection: DigestSection = {
  name: 'held-final-red',
  title: 'Held-out steps red in the final run',
  rank: 31,
  lines: ({ tickets }) => tickets.flatMap((ticket) => heldFinalLines(ticket.id, ticket.heldFinal ?? [], 'red')),
}

/** The steps that the final held-out run could not run, apart from the red ones (#val-heldout-g2). */
export const heldFinalNotRunSection: DigestSection = {
  name: 'held-final-not-run',
  title: 'Held-out steps not run in the final run',
  rank: 32,
  lines: ({ tickets }) => tickets.flatMap((ticket) => heldFinalLines(ticket.id, ticket.heldFinal ?? [], 'not-run')),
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
digestSections.register(questionsSection)
digestSections.register(proposedCardsSection)
digestSections.register(rulingsSection)
digestSections.register(adviceSection)
digestSections.register(heldOutSection)
digestSections.register(heldFinalRedSection)
digestSections.register(heldFinalNotRunSection)
digestSections.register(mergedSection)
digestSections.register(budgetSection)
digestSections.register(notBuiltSection)
digestSections.register(parkedSection)
digestSections.register(maskedSection)
digestSections.register(measuresSection)

/** The digest text of a run: a heading, then each section that has lines, in rank order. */
export function buildDigest(input: DigestInput, registry: DigestRegistry = digestSections): string {
  const out = [`# Run ${input.run} over ${input.subtree}`]
  for (const section of registry.list()) {
    const lines = section.lines(input)
    if (lines.length > 0) out.push('', `## ${section.title}`, ...lines)
  }
  return `${out.join('\n')}\n`
}
