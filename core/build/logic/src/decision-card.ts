import type { Decision } from '@werk/board'

/** One write that proposes a decision's card. The core runs them in order, each against the map the one before left (#build-decision-card). */
export type CardStep =
  | {
      op: 'add'
      id: string
      kind: 'card' | 'option'
      title: string
      why?: string
      whyNot?: string
      parent?: string
      who?: 'you'
      unchallenged?: string
    }
  | { op: 'link'; from: string; to: string; type: 'depends_on' | 'alternative_to'; why: string }
  | { op: 'kill'; id: string; text: string }
  | { op: 'status'; id: string; status: 'decided' }

/** The id of the option at a place of the decision's list. */
export const optionId = (card: string, place: number) => `${card}:opt${place}`

/**
 * The writes that turn one decision into a proposed card that is already decided, with the person as its decider: the rule as its title, a refines place under the card it
 * names, a depends_on link for each card it rests on with the reason the builder gave, the review condition as its kill criterion, and every option but the chosen one as a
 * rejected option. The chosen option is found by its place, never by its words. A decision of one option carries the builder's own statement, and the card never gets one of its own.
 */
export function decisionCardSteps(decision: Decision): CardStep[] {
  const id = decision.id
  const steps: CardStep[] = [
    {
      op: 'add',
      id,
      kind: 'card',
      title: decision.rule,
      why: decision.why,
      parent: decision.card,
      who: 'you',
      ...(decision.unchallenged === undefined ? {} : { unchallenged: decision.unchallenged }),
    },
  ]
  decision.options.forEach((option, place) => {
    if (place === decision.chosen) return
    const option_id = optionId(id, place)
    steps.push(
      { op: 'add', id: option_id, kind: 'option', title: option.label, whyNot: option.why === '' ? option.label : option.why },
      { op: 'link', from: option_id, to: id, type: 'alternative_to', why: '' },
    )
  })
  for (const basis of decision.basis) steps.push({ op: 'link', from: id, to: basis.card, type: 'depends_on', why: basis.reason })
  steps.push({ op: 'kill', id, text: decision.review }, { op: 'status', id, status: 'decided' })
  return steps
}
