/**
 * The decisions agents make during a run, and how they reach the map. See #build-agent-decisions
 * and #build-arbiter.
 *
 * A run makes many small choices that no decided card gives: a builder picks a name or a data
 * shape, the arbiter settles a gap the grader says needs a decision. None of them waits for a
 * person. Each is a line on the board, shown on its ticket and its plan while the run goes on,
 * and each becomes a proposed card on the map when the run ends, so the person reviews them all
 * at once and reworks only what they disagree with.
 *
 * Pure: the text of a decision and of its card.
 */

/** Who made the choice, and what raised the question. */
export type DecisionBy = 'builder' | 'arbiter'
export type DecisionSource = 'builder' | 'grader' | 'dispute' | 'review' | 'heldout'

export type AgentDecision = {
  /** The ticket whose build made it. */
  ticket: string
  /** Unique inside the ticket: d1, d2, ... */
  decision: string
  question: string
  /** The answer, as a rule in one sentence: the title of its card. */
  rule: string
  options: Array<{ label: string; why: string }>
  /** The label of the chosen option. */
  chosen: string
  /** Why the chosen option wins: the why of its card. */
  reason: string
  by: DecisionBy
  source: DecisionSource
  /** The decided cards the choice rests on; the first is the card it refines. */
  cards: string[]
  /** The arbiter could rank no option: the ticket waits for a person. */
  blocking?: true
  pass?: number
  at?: string
  /** The proposed card the decision became when its run ended. */
  card?: string
  /** #build-dispute: the grade lines the arbiter ruled wrong for this ticket. */
  waives?: string[]
}

/** The next free decision id of a ticket. */
export const nextDecisionId = (made: AgentDecision[]) => `d${made.length + 1}`

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .split('-')
    .filter((w) => w.length > 2 && !['the', 'and', 'for', 'with', 'that', 'this', 'are', 'its'].includes(w))
    .slice(0, 4)
    .join('-')

/** The id of the card a decision becomes: its parent card, then words of its rule. A suffix
 *  makes it unique against `taken`. */
export function cardIdOf(d: AgentDecision, taken: (id: string) => boolean): string {
  const base = `${d.cards[0] ?? 'agent'}-${slug(d.rule) || d.decision}`
  let id = base
  for (let n = 2; taken(id); n++) id = `${base}-${n}`
  return id
}

/** The card a decision becomes: the rule as its title, the reason as its why, the question and
 *  the options weighed in its body. Each option not chosen becomes a rejected option. */
export function cardTextOf(d: AgentDecision): { title: string; why: string; body: string; rejected: Array<{ title: string; whyNot: string }> } {
  const chosen = d.options.find((o) => o.label === d.chosen)
  const body = [`It answers: ${d.question}`, chosen && chosen.why && chosen.why !== d.reason ? chosen.why : ''].filter(Boolean).join('\n\n')
  const rejected = d.options.filter((o) => o.label !== d.chosen).map((o) => ({ title: o.label, whyNot: o.why || 'not chosen' }))
  return { title: d.rule, why: d.reason, body, rejected }
}

/** A decision as a line of a brief or a digest. */
export const decisionLine = (d: AgentDecision) => `${d.rule} (${d.by === 'arbiter' ? 'the arbiter' : 'the builder'} answered: ${d.question})`

/** The decisions a builder and its grader hold to, as text: every decision of the ticket's run
 *  so far, so one ticket's choice binds the next ticket too. */
export function decisionsSection(made: AgentDecision[]): string {
  if (!made.length) return ''
  return `## Decisions made during this run

No decided card gave these, so an agent of this run chose each one. The person reviews them after the run. Until then, hold to each as if it were a decided card. A diff that follows one does not contradict the cards, and a gap one of them answers is closed.

${made.map((d) => `- ${d.ticket} ${d.decision}: ${d.rule.replace(/\.$/, '')}. ${d.reason}`).join('\n')}
`
}
