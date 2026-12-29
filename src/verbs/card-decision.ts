/**
 * `werk card-decision`: what became of a decision that an agent of a run made. See
 * #build-run-review.
 *
 * The review at the end of a run places every decision of the run: in a proposed card, in a
 * proposed amend of a card, or in no card. It records each result here, and the program reads
 * the records, so no decision gets lost in a long session. A record goes on the board, never in
 * the map: this verb proposes and accepts nothing.
 */
import { appendBoard, foldBoard, readBoard } from '../board.ts'
import type { Ticket } from '../board.ts'
import { becomesCard, decisionRef, needsCard } from '../decisions.ts'
import { fold } from '../fold.ts'
import { readEvents } from '../log.ts'
import { paths } from '../project.ts'
import { registerVerb } from '../verbs.ts'
import type { Flags } from '../verbs.ts'

const FORM = 'card-decision <ticket>:<dN>... --card <id> | --no-card "<why>", or card-decision --open <run>'

const word = (flags: Flags, name: string) => {
  const v = flags[name]
  if (v === true) throw new Error(`--${name} needs a value: werk ${FORM}`)
  return v?.trim()
}

/** The decisions of a run that have no record, and those whose card is not in the map. */
function open(run: string, tickets: Ticket[]): string[] {
  const mine = tickets.filter((t) => t.run === run && !t.archived)
  if (!mine.length) throw new Error(`no tickets of run "${run}" on the board`)
  const g = fold(readEvents(paths.log))
  const made = mine.flatMap((t) => t.decisions)
  const waiting = made.filter((d) => needsCard(d) || (d.card && !g.nodes.has(d.card)))
  if (!waiting.length) return [`every decision of run ${run} has a card or a reason`]
  return [
    `${waiting.length} decision(s) of run ${run} have no card and no reason:`,
    ...waiting.map((d) => `${decisionRef(d)}${d.card ? ` (its card #${d.card} is not in the map)` : ''}: ${d.rule}`),
  ]
}

/** Why `card` cannot hold a decision, or nothing with whether it is an amend. A decision waits
 *  for a person in a ghost, or in a proposed change of a card of the map. */
function holder(card: string): { amend: boolean } {
  const n = fold(readEvents(paths.log)).nodes.get(card)
  if (n?.kind !== 'card') throw new Error(`"${card}" is not a card in the map. Propose it first, then record the decision.`)
  if (n.proposed) return { amend: false }
  if (n.pending && !n.pending.remove) return { amend: true }
  throw new Error(
    `"${card}" has no proposal that waits for a person, so it cannot take a decision. ` +
      `Propose an amend with "werk propose ${card} --ops ..". If the card already says what the decision says, record --no-card with that reason.`,
  )
}

export function cardDecisionCommand(refs: string[], flags: Flags): string[] {
  const tickets = foldBoard(readBoard()).tickets
  const run = word(flags, 'open')
  if (run) return open(run, [...tickets.values()])
  const card = word(flags, 'card')?.replace(/^#/, '')
  const why = word(flags, 'no-card')?.replace(/\s+/g, ' ')
  if (!refs.length || !!card === !!why) throw new Error(`werk ${FORM}`)
  // Every name is checked before the first record, so a wrong one records nothing.
  const found = refs.map((ref) => {
    const at = ref.lastIndexOf(':')
    const id = ref.slice(0, at).replace(/^#/, '')
    const d = tickets.get(id)?.decisions.find((x) => x.decision === ref.slice(at + 1))
    if (at < 0 || !d) throw new Error(`no decision "${ref}" on the board: name it as <ticket>:<dN>`)
    if (!becomesCard(d)) throw new Error(`"${ref}" stays on the board and takes no card`)
    return { id, decision: d.decision }
  })
  if (card) {
    const { amend } = holder(card)
    for (const f of found) appendBoard('ticket.decision.carded', { ...f, card, ...(amend ? { amend: true as const } : {}) })
    return [`recorded ${refs.join(', ')} in ${amend ? 'the proposed amend of' : 'the proposed card'} ${card}`]
  }
  for (const f of found) appendBoard('ticket.decision.no-card', { ...f, why: why! })
  return [`recorded no card for ${refs.join(', ')}`]
}

registerVerb({
  name: 'card-decision',
  summary: `${FORM}   record what became of a decision of a run: the review at its end does (#build-run-review)`,
  run: ({ positional, flags }) => cardDecisionCommand(positional, flags),
})
