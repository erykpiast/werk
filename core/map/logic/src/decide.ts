import { type Card, type MapState, WHO } from './state.ts'
import { isHeld } from './tree.ts'
import { brokenBasis, basisOf, type Marks, NO_MARKS } from './wait.ts'

export type Fact = 'who' | 'basis' | 'option' | 'kill'

/** One missing fact, with the commands that fix it: any one of them is enough. */
export interface Missing {
  fact: Fact
  problem: string
  fixes: string[]
}

const q = (text: string) => `"${text}"`

/** The options weighed against a card. A real card counts only the options that are real. */
export function optionsOf(state: MapState, card: Card): Card[] {
  const found: Card[] = []
  for (const link of state.links) {
    if (link.type !== 'alternative_to' || link.to !== card.id) continue
    if (!card.ghost && isHeld(state, link)) continue
    const option = state.cards.get(link.from)
    if (option?.kind === 'option') found.push(option)
  }
  return found
}

/** The rejected options of a card in the order the log added them, whether or not the person accepted them yet. */
function rejectedOf(state: MapState, id: string): string[] {
  const linked = new Set(state.links.filter((link) => link.type === 'alternative_to' && link.to === id).map((link) => link.from))
  return state.order.filter((each) => linked.has(each))
}

function whoFact(card: Card): Missing | undefined {
  if (card.who !== null) return undefined
  return {
    fact: 'who',
    problem: 'who decides is not set',
    fixes: WHO.map((who) => `werk edit ${card.id} --who ${who}`),
  }
}

function basisFact(state: MapState, card: Card, marks: Marks): Missing | undefined {
  const broken = brokenBasis(state, card.id, marks)
  if (broken.length > 0) {
    const names = broken.map((each) => `#${each} (${marks.stale?.has(each) ? 'stale' : (state.cards.get(each)?.status ?? 'open')})`)
    return {
      fact: 'basis',
      problem: `the card waits on its basis ${names.join(', ')}: it is decided when that basis holds, and a waiver does not end the wait`,
      fixes: broken.map((each) => `werk status ${each} decided`),
    }
  }
  if (basisOf(state, card.id).length > 0 || card.noBasis.trim() !== '') return undefined
  return {
    fact: 'basis',
    problem: 'no basis: the card has no parent and no depends_on link',
    fixes: [
      `werk link ${card.id} <decided-card-id> --type depends_on --why ${q('what this card takes from that card')}`,
      `werk edit ${card.id} --no-basis ${q('why the card has no basis')}`,
    ],
  }
}

function optionFact(state: MapState, card: Card): Missing | undefined {
  if (card.who === 'me' || card.who === 'prototype') return undefined
  if (optionsOf(state, card).length > 0 || card.unchallenged.trim() !== '') return undefined
  return {
    fact: 'option',
    problem: 'no option was weighed, and the card does not say that none was',
    fixes: [
      `werk add ${card.id}:opt0 --kind option --title ${q('the rejected choice')} --why_not ${q('why it lost')} and werk link ${card.id}:opt0 ${card.id} --type alternative_to`,
      `werk edit ${card.id} --unchallenged ${q('why no other option was weighed')}`,
    ],
  }
}

function killFact(state: MapState, card: Card): Missing | undefined {
  if (card.kills.length > 0) return undefined
  const fallback = rejectedOf(state, card.id)[0]
  const tail = fallback === undefined ? '' : ` --fallback ${fallback}`
  return {
    fact: 'kill',
    problem: 'no kill criterion: say what must become true to revisit this decision',
    fixes: [
      `werk kill ${card.id} --form metric --source "" --metric "" --threshold "" --window "" --min-sample ${tail}`.trimEnd(),
      `werk kill ${card.id} --form manual --text ""${tail}`,
      `werk kill ${card.id} --form no-metric --reason unclear|cheap|slow|values|constraint --text ""${tail}`,
      `werk kill ${card.id} --form revisit${tail}`,
    ],
  }
}

/**
 * The decide check over the folded map: the four facts in order, and every one that is missing. An empty list passes.
 * The facts are read from the log's state and never from prose.
 */
export function decideCheck(state: MapState, id: string, marks: Marks = NO_MARKS): Missing[] {
  const card = state.cards.get(id)
  if (!card) return []
  return [whoFact(card), basisFact(state, card, marks), optionFact(state, card), killFact(state, card)].filter((fact) => fact !== undefined)
}

/** The refusal text of a failed decide: one entry per missing fact, each with the commands that fix it, in one message. */
export function formatMissing(id: string, missing: Missing[]): string {
  const lines = [`#${id} cannot be decided: ${missing.length} ${missing.length === 1 ? 'fact is' : 'facts are'} missing`]
  for (const item of missing) {
    lines.push(`- ${item.fact}: ${item.problem}`)
    for (const [index, fix] of item.fixes.entries()) lines.push(`    ${index === 0 ? 'fix:' : 'or: '} ${fix}`)
  }
  return lines.join('\n')
}

/** Whether a refusal is the decide check's list of missing facts: the page sends such a refusal to the chat, where the agent can supply the facts (#ui-accept-refusal). */
export const isMissingFactRefusal = (message: string): boolean => /#\S+ cannot be decided: \d+ facts? (?:is|are) missing/.test(message)

/**
 * The refusal for a free change that takes away the last option of a decided card that needs one (#map-frozen), or undefined.
 * A card decided by me or by a prototype, or one that states that none was weighed, needs no option.
 */
export function lastOptionRefusal(state: MapState, optionId: string): string | undefined {
  const link = state.links.find((each) => each.type === 'alternative_to' && each.from === optionId)
  const card = link === undefined ? undefined : state.cards.get(link.to)
  if (card?.kind !== 'card' || card.ghost || card.status !== 'decided') return undefined
  if (card.who === 'me' || card.who === 'prototype' || card.unchallenged.trim() !== '') return undefined
  if (optionsOf(state, card).some((option) => option.id !== optionId)) return undefined
  return `#${card.id} is decided and #${optionId} is its last option: add another option first, or state that none was weighed with werk propose ${card.id} --unchallenged "<why>"`
}
