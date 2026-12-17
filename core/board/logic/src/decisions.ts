import type { BoardEvent } from './events.ts'
import type { BoardState, Decision, DecisionOption } from './state.ts'

/** The events of the card obligation of a build and of the decisions a builder records (#build-card-obligation, #build-agent-decisions). */
export const DECISION_TYPES = ['board:obligation-opened', 'board:followed', 'board:decided'] as const

const isText = (value: unknown): value is string => typeof value === 'string' && value.trim() !== ''
const isNames = (value: unknown): value is string[] => Array.isArray(value) && value.every(isText)
const isOption = (value: unknown): value is DecisionOption =>
  typeof value === 'object' && value !== null && isText((value as DecisionOption).label) && typeof (value as DecisionOption).why === 'string'
const isBasis = (value: unknown): value is { card: string; reason: string } =>
  typeof value === 'object' && value !== null && isText((value as { card: string }).card) && isText((value as { reason: string }).reason)

const quote = (text: string) => JSON.stringify(text)

/** The call that records a decision, written out with the words of the event: a refusal prints it so that the builder fixes the call at once. */
export function decideCall(event: BoardEvent, extra = ''): string {
  const options = Array.isArray(event.options) ? (event.options as DecisionOption[]) : []
  const chosen = options[event.chosen as number]
  const cards = [event.card, ...((Array.isArray(event.basis) ? event.basis : []) as { card: string }[]).map((b) => b.card)]
  const basis = (Array.isArray(event.basis) ? event.basis : []) as { card: string; reason: string }[]
  const parts = [
    `werk decide ${String(event.id)}`,
    `--question ${quote(String(event.question ?? ''))}`,
    ...options.map((o) => `--option ${quote(o.why === '' ? o.label : `${o.label} — ${o.why}`)}`),
    `--chosen ${quote(chosen?.label ?? '')}`,
    `--rule ${quote(String(event.rule ?? ''))}`,
    `--why ${quote(String(event.why ?? ''))}`,
    `--review ${quote(String(event.review ?? ''))}`,
    ...cards.map((card) => `--card ${String(card)}`),
    ...basis.map((b) => `--basis ${quote(`${b.card} — ${b.reason}`)}`),
  ]
  return `${parts.join(' ')}${extra}`
}

/** The ticket's latest obligation: the one a new decision or record belongs to. */
export function latestObligation(state: BoardState, ticket: string) {
  return [...state.obligations.values()].filter((o) => o.ticket === ticket).at(-1)
}

/** The decisions that the builders of one run recorded, in the order they were made (#build-agent-decisions). */
export const runDecisions = (state: BoardState, run: string): Decision[] => state.decisions.filter((d) => d.run === run)

/** The reason a decision-record event is refused, or undefined when the board can take it. */
export function decisionRefusal(state: BoardState, event: BoardEvent): string | undefined {
  if (!isText(event.id)) return 'the event names no ticket'
  const ticket = state.tickets.get(event.id)
  if (!ticket) return `no ticket ${event.id} on the board`
  switch (event.type) {
    case 'board:obligation-opened': {
      if (!isText(event.obligation)) return 'an obligation has an id'
      if (!isText(event.run)) return 'an obligation names its run'
      if (!isNames(event.cards)) return 'an obligation names the cards its ticket cites'
      if (state.obligations.has(event.obligation)) return `obligation ${event.obligation} is open already`
      return undefined
    }
    case 'board:followed': {
      const obligation = isText(event.obligation) ? state.obligations.get(event.obligation) : undefined
      if (!obligation) return `no obligation ${String(event.obligation)}: it is the id that the build's prompt names`
      if (obligation.ticket !== event.id) return `obligation ${obligation.id} belongs to ${obligation.ticket}, not ${event.id}`
      if (obligation.status !== 'open') return `obligation ${obligation.id} is closed already`
      if (!isNames(event.cards) || event.cards.length === 0) return 'a record of no new decision names the decided cards the pass followed'
      return undefined
    }
    case 'board:decided': {
      const obligation = isText(event.obligation) ? state.obligations.get(event.obligation) : undefined
      if (!obligation) return `no obligation ${String(event.obligation)}: a decision belongs to the obligation of a build`
      if (obligation.ticket !== event.id) return `obligation ${obligation.id} belongs to ${obligation.ticket}, not ${event.id}`
      for (const field of ['question', 'rule', 'why', 'review', 'card'] as const)
        if (!isText(event[field])) return `a decision needs its ${field === 'review' ? 'review condition (--review)' : field}`
      if (!Array.isArray(event.options) || event.options.length === 0 || !event.options.every(isOption))
        return 'a decision lists its options, each with a label'
      const chosen = event.chosen
      if (!Number.isInteger(chosen) || (chosen as number) < 0 || (chosen as number) >= event.options.length)
        return 'the chosen answer is one of the options'
      if (!Array.isArray(event.basis) || !event.basis.every(isBasis))
        return 'each basis line names a card and gives the reason the choice takes from it'
      const basis = event.basis as { card: string }[]
      if (new Set(basis.map((b) => b.card)).size !== basis.length) return 'a card has one basis line'
      if (basis.some((b) => b.card === event.card)) return 'the card the decision refines is not also a basis line'
      const unchallenged = typeof event.unchallenged === 'string' ? event.unchallenged.trim() : ''
      if (event.options.length === 1 && unchallenged === '')
        return `a decision with one option needs the statement that no other option was weighed. Run the call again with the statement added:\n${decideCall(event, ' --unchallenged "<why no other option was weighed>"')}`
      if (event.options.length > 1 && unchallenged !== '') return 'a decision that weighed other options carries no statement that none was weighed'
      return undefined
    }
    default:
      return `no rule for ${event.type}`
  }
}

/** Applies a decision-record event that `decisionRefusal` accepted. A decision closes the obligation it names, and a record of no new decision closes it too. */
export function applyDecision(state: BoardState, event: BoardEvent): void {
  const ticket = event.id as string
  switch (event.type) {
    case 'board:obligation-opened':
      state.obligations.set(event.obligation as string, {
        id: event.obligation as string,
        ticket,
        run: event.run as string,
        cards: event.cards as string[],
        status: 'open',
        followed: [],
        decisions: 0,
      })
      return
    case 'board:followed': {
      const obligation = state.obligations.get(event.obligation as string)
      if (!obligation) return
      obligation.status = 'followed'
      obligation.followed = event.cards as string[]
      return
    }
    case 'board:decided': {
      const obligation = state.obligations.get(event.obligation as string)
      if (!obligation) return
      if (obligation.status === 'open') obligation.status = 'decided'
      obligation.decisions++
      const number = state.decisions.filter((d) => d.ticket === ticket).length + 1
      state.decisions.push({
        id: `${ticket.replace('/', '-')}-d${number}`,
        ticket,
        run: obligation.run,
        obligation: obligation.id,
        question: event.question as string,
        options: event.options as DecisionOption[],
        chosen: event.chosen as number,
        rule: event.rule as string,
        why: event.why as string,
        review: event.review as string,
        card: event.card as string,
        basis: event.basis as { card: string; reason: string }[],
        ...(typeof event.unchallenged === 'string' && event.unchallenged.trim() !== '' ? { unchallenged: event.unchallenged } : {}),
      })
    }
  }
}

/** The words of a call to record a decision, as the command line reads them. */
export interface DecideInput {
  ticket: string
  obligation: string
  question: string
  /** Each option as `<label> — <why>`. The reason is optional. */
  options: string[]
  /** The label of the chosen option. A label that no option has joins the list as one more option. */
  chosen: string
  rule: string
  why: string
  review: string
  /** The card the decision refines, then the cards it rests on. */
  cards: string[]
  /** One line `<card> — <what the choice takes from it>` for each card after the first. */
  basis: string[]
  unchallenged?: string
}

const DASH = /\s[—–-]\s/
const cardId = (id: string) => (id.startsWith('#') ? id.slice(1) : id).trim()

function splitDash(text: string): { head: string; tail: string } {
  const found = DASH.exec(text)
  if (!found) return { head: text.trim(), tail: '' }
  return { head: text.slice(0, found.index).trim(), tail: text.slice(found.index + found[0].length).trim() }
}

/**
 * Reads the words of a decide call into the fields of the board event, or names the first thing that makes the call unreadable. The chosen answer is
 * marked by its place in the list, so it never counts among the rejected ones (#build-decision-card).
 */
export function decisionFields(input: DecideInput): { ok: true; fields: Record<string, unknown> } | { ok: false; error: string } {
  const options = input.options.map((text) => splitDash(text)).map(({ head, tail }): DecisionOption => ({ label: head, why: tail }))
  if (options.some((o) => o.label === '')) return { ok: false, error: 'an option has a label: write it as "<label> — <why>"' }
  const label = input.chosen.trim()
  let chosen = options.findIndex((o) => o.label === label)
  if (chosen === -1) {
    options.push({ label, why: '' })
    chosen = options.length - 1
  }
  const cards = [...new Set(input.cards.map(cardId).filter((id) => id !== ''))]
  const [card, ...rest] = cards
  if (card === undefined) return { ok: false, error: 'a decision refines a card: name it with --card' }
  const basis: { card: string; reason: string }[] = []
  for (const line of input.basis) {
    const { head, tail } = splitDash(line)
    const id = cardId(head)
    if (!rest.includes(id)) return { ok: false, error: `the basis line for ${id || line} names a card that no --card cites` }
    if (tail === '') return { ok: false, error: `the basis line for ${id} gives no reason: write it as "${id} — <what the choice takes from it>"` }
    if (basis.some((b) => b.card === id)) return { ok: false, error: `card ${id} has two basis lines` }
    basis.push({ card: id, reason: tail })
  }
  const missing = rest.filter((id) => !basis.some((b) => b.card === id))
  if (missing.length > 0)
    return { ok: false, error: `card ${missing[0]} has no basis line: add --basis "${missing[0]} — <what the choice takes from it>"` }
  return {
    ok: true,
    fields: {
      id: input.ticket,
      obligation: input.obligation,
      question: input.question,
      options,
      chosen,
      rule: input.rule,
      why: input.why,
      review: input.review,
      card,
      basis,
      ...(input.unchallenged === undefined ? {} : { unchallenged: input.unchallenged }),
    },
  }
}
