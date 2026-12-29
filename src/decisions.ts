/**
 * The decisions agents make during a run, and how they reach the map. See #build-agent-decisions
 * and #build-arbiter.
 *
 * A run makes choices that no decided card gives: a builder picks a behaviour a person can judge
 * from its words (#build-decision-scope), the arbiter settles a gap the grader says needs a
 * decision. None of them waits for a person. Each is a line on the board, shown on its ticket and its plan while the run goes on.
 * When the run ends, one review agent reads them all and records for each the card that holds it,
 * or the reason it needs none (#build-run-review). A card it proposes is already decided, so the
 * person reviews the cards at once and reworks only what they disagree with (#build-decision-card).
 *
 * Pure: the text of a decision and of its card.
 */

/** Who made the choice, and what raised the question. */
/** The most words a decision's title may have: a card title names the choice, and the rule holds
 *  the details (#map-wording). */
export const MAX_DECISION_TITLE_WORDS = 15

export type DecisionBy = 'builder' | 'arbiter'
export type DecisionSource = 'builder' | 'grader' | 'dispute' | 'review' | 'heldout'

export type AgentDecision = {
  /** The ticket whose build made it. */
  ticket: string
  /** Unique inside the ticket: d1, d2, ... */
  decision: string
  question: string
  /** The answer, as a rule in one sentence, with every detail the next builders need. */
  rule: string
  /** The choice in a few words: the title of its card. Records older than it have none, and
   *  their card takes the rule as its title (#build-decision-card). */
  title?: string
  options: Array<{ label: string; why: string }>
  /** The label of the chosen option. */
  chosen: string
  /** The place of the chosen option in `options`. It, not the label, marks the chosen one
   *  (#build-decision-card). Records older than it have none. */
  chosenIndex?: number
  /** Why the chosen option wins: the why of its card. */
  reason: string
  /** The condition under which the choice should be reviewed: the kill criterion of its card
   *  (#build-decision-card). Records older than it have none. */
  review?: string
  by: DecisionBy
  source: DecisionSource
  /** The decided cards the choice rests on; the first is the card it refines. */
  cards: string[]
  /** What the choice takes from each cited card, by card id: the reason of its depends_on edge
   *  (#build-decision-card). A cited card with none gets a plain reason. */
  basis?: Record<string, string>
  /** Why no other option was weighed, in the words of whoever made the choice. A decision with
   *  only the chosen option has it (#build-decision-card-builder-decision-only-one). */
  unchallenged?: string
  /** The arbiter could rank no option: the ticket waits for a person. */
  blocking?: true
  /** On a question about a held-out step: why a later verdict of the judge on the step replaced
   *  it. The question waits for no answer. */
  superseded?: string
  pass?: number
  at?: string
  /** The card that holds the decision, as the review at the end of the run recorded it
   *  (#build-run-review): a proposed card, or a card of the map with a proposed amend. */
  card?: string
  /** The card was in the map already, and the decision waits in its proposed amend. */
  amend?: boolean
  /** Why the decision needs no card, in the review's words. */
  noCard?: string
  /** #build-dispute: the grade lines the arbiter ruled wrong for this ticket. */
  waives?: string[]
}

/** #val-heldout-own-leaves: the judge's question on a held-out step, where two cards disagree or
 *  none says anything. It has no answer yet, so it binds no builder and becomes no card. */
export const isStepQuestion = (d: Pick<AgentDecision, 'source' | 'blocking'>) => d.source === 'heldout' && !!d.blocking

/** Whether a decision becomes a card when its run ends. An arbiter's ruling on a dispute
 *  between the builder and the grader (#build-dispute) binds the run and shows in its digest,
 *  but stays on the board: it rules on one ticket's code, not on the product. A question on a
 *  held-out step stays on the board too. */
export const becomesCard = (d: Pick<AgentDecision, 'source' | 'blocking'>) => d.source !== 'dispute' && !isStepQuestion(d)

/** Whether a decision still waits for the review at the end of a run: it becomes a card, and it
 *  has no card and no reason for none (#build-run-review). */
export const needsCard = (d: Pick<AgentDecision, 'source' | 'blocking' | 'card' | 'noCard'>) => becomesCard(d) && !d.card && !d.noCard

/** How a decision is named across tickets. */
export const decisionRef = (d: Pick<AgentDecision, 'ticket' | 'decision'>) => `${d.ticket}:${d.decision}`

/** The next free decision id of a ticket. */
export const nextDecisionId = (made: AgentDecision[]) => `d${made.length + 1}`

/** The answer an option or a chosen text names: the part before a " — " reason, without a
 *  closing period, in lower case. Agents often write the chosen answer with its reason
 *  attached, while the option's label has none. */
const answerOf = (s: string) =>
  s
    .split(/\s+(?:—|--)\s+/)[0]
    .trim()
    .replace(/[.\s]+$/, '')
    .toLowerCase()

/** Whether two texts name the same answer: equal once the reason is cut, or one is the other
 *  with a clause added after a comma, semicolon, colon or bracket. */
export function sameAnswer(a: string, b: string): boolean {
  const x = answerOf(a)
  const y = answerOf(b)
  if (!x || !y) return false
  if (x === y) return true
  const [short, long] = x.length < y.length ? [x, y] : [y, x]
  return long.startsWith(short) && /^\s*[,;:(]/.test(long.slice(short.length))
}

/** Split an option as an agent writes it, "<label> — <why>". */
export function splitOption(text: string): { label: string; why: string } {
  const [label, ...why] = text.split(/\s+(?:—|--)\s+/)
  return { label: label.trim(), why: why.join(' — ').trim() }
}

/** The options of a new decision with the chosen one marked by its place. A chosen text that
 *  names no option joins them, first. */
export function markChosen(
  options: Array<{ label: string; why: string }>,
  chosen: string,
): { options: Array<{ label: string; why: string }>; chosen: string; chosenIndex: number } {
  const i = options.findIndex((o) => o.label === chosen)
  const at = i >= 0 ? i : options.findIndex((o) => sameAnswer(o.label, chosen))
  if (at >= 0) return { options, chosen: options[at].label, chosenIndex: at }
  const own = splitOption(chosen)
  return { options: [own, ...options], chosen: own.label, chosenIndex: 0 }
}

/** The place of the chosen option: the recorded index, or for an older record the first option
 *  whose label names the chosen answer. -1 when none does. */
export function chosenIndexOf(d: Pick<AgentDecision, 'options' | 'chosen' | 'chosenIndex'>): number {
  if (Number.isInteger(d.chosenIndex) && d.options[d.chosenIndex as number]) return d.chosenIndex as number
  const exact = d.options.findIndex((o) => o.label === d.chosen)
  return exact >= 0 ? exact : d.options.findIndex((o) => sameAnswer(o.label, d.chosen))
}

/** The words of a decision in the form of its card (#build-decision-card), which the review
 *  reads: the short title as its title, the reason
 *  as its why, and as its body the rule, then the chosen option's own reasoning when it says more
 *  than the why. A record with no short title takes the rule as its title instead. Each
 *  option not chosen becomes a rejected option. A record with an index marks the chosen one by
 *  its place alone. In an older record, an option that names the chosen answer again — it holds
 *  the chosen text twice, once with its reason and once without — is the chosen one too. */
export function cardTextOf(d: AgentDecision): {
  title: string
  why: string
  body: string
  review?: string
  rejected: Array<{ title: string; whyNot: string }>
} {
  const at = chosenIndexOf(d)
  const chosenLabel = at >= 0 ? d.options[at].label : d.chosen
  const marked = Number.isInteger(d.chosenIndex) && at === d.chosenIndex
  const isChosen = (o: { label: string }, i: number) =>
    i === at || (!marked && (o.label === d.chosen || sameAnswer(o.label, chosenLabel) || sameAnswer(o.label, d.chosen)))
  const own = [splitOption(d.chosen).why, ...d.options.filter(isChosen).map((o) => o.why)].find((w) => w && w !== d.reason) ?? ''
  const rejected = d.options.filter((o, i) => !isChosen(o, i)).map((o) => ({ title: o.label, whyNot: o.why || 'not chosen' }))
  const review = d.review?.trim()
  const title = d.title?.trim()
  // The rule opens the body only when the title does not already hold it.
  const body = title ? [d.rule.trim(), own].filter(Boolean).join('\n\n') : own
  return { title: (title || d.rule.trim()).replace(/\.$/, ''), why: d.reason, body, ...(review ? { review } : {}), rejected }
}

/** A decision as a line of a brief or a digest. */
export const decisionLine = (d: AgentDecision) =>
  `${d.rule} (${d.by === 'arbiter' ? 'the arbiter' : 'the builder'} answered: ${d.question})`

/** The decisions a builder and its grader hold to, as text: every decision of the ticket's run
 *  so far, so one ticket's choice binds the next ticket too. */
export function decisionsSection(made: AgentDecision[]): string {
  if (!made.length) return ''
  return `## Decisions made during this run

No decided card gave these, so an agent of this run chose each one. The person reviews them after the run. Until then, hold to each as if it were a decided card. A diff that follows one does not contradict the cards, and a gap one of them answers is closed.

${made.map((d) => `- ${d.ticket} ${d.decision}: ${d.rule.replace(/\.$/, '')}. ${d.reason}`).join('\n')}
`
}
