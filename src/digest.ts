/**
 * The run digest: what a person reads at G2 after a run that nobody watched. See
 * #build-run-digest.
 *
 * A run no longer stops for a person. It ends when every ticket is merged or parked, and G2
 * opens on this digest: what merged, what is parked and why, every decision the agents made,
 * every test that merged red because it was red on the base too, the held-out evidence, and
 * the run's measures under the pipeline code that ran it.
 *
 * Pure: it reads the run's tickets, the board's events and the pass records.
 */
import type { BoardEvent, BoardEventMap, Ticket } from './board.ts'
import type { ReviewOutcome } from './card-review.ts'
import type { PassFacts } from './pipeline.ts'
import { becomesCard, decisionLine, decisionRef, isStepQuestion, needsCard } from './decisions.ts'
import type { AgentDecision } from './decisions.ts'
import { groupLines } from './final-sort-text.ts'
import { monitorLines } from './run-monitor.ts'
import { stampLabel } from './stamp.ts'
import type { Stamp } from './stamp.ts'

export type Digest = { text: string; merged: number; parked: number; decisions: number; questions: number }

const money = (n: number) => `$${n.toFixed(2)}`

/** #build-run-review: the proposed cards that the review reworked, in its thematic groups with one
 *  short sentence per card, then what it merged, moved or discarded. A review that did not run
 *  says so, and the proposals stand as the agents wrote them. Nothing without a review. */
export function reviewLines(review: ReviewOutcome | undefined): string[] {
  if (!review) return []
  if (!review.ran) return ['## Proposed cards, not reviewed', '', `The review did not run to an end: ${review.why}`, '']
  const { groups, notes, unknown, alone } = review.result
  const lines = ['## Proposed cards, reviewed', '']
  if (alone) lines.push('The review session had no tool to start a subagent, so one agent did all of it.', '')
  if (!groups.length) lines.push('No card waits for you from this run.', '')
  for (const g of groups) lines.push(`### ${g.title}`, '', ...g.cards.map((c) => `- #${c.id}${c.sentence ? ` — ${c.sentence}` : ''}`), '')
  if (notes.length)
    lines.push(
      '### Merged, moved or discarded',
      '',
      ...notes.map((n) => `- ${n.kind}${n.card ? ` #${n.card}` : ''}${n.text ? `: ${n.text}` : ''}`),
      '',
    )
  if (unknown?.length) lines.push(`Not found in the map, so check them: ${unknown.map((c) => `#${c}`).join(', ')}.`, '')
  return lines
}

/** What the review made of a decision, as the end of its line (#build-run-review). */
function outcomeOf(d: AgentDecision): string {
  if (d.card) return d.amend ? ` — in a proposed amend of #${d.card}` : ` — proposed as #${d.card}`
  if (d.noCard) return ` — no card: ${d.noCard}`
  return becomesCard(d) ? '' : ' — a ruling on a dispute, kept on the board'
}

const REPAIR_RESULT = { pass: 'green', fail: 'still red', 'not-run': 'not run' }

/** #val-heldout-own-leaves: each held-out step that the judge rewrote or dropped, with the card
 *  words that rule it out, then each other step it read that no follow-up and no question holds. */
function judgedLines(events: BoardEvent[], since: string): string[] {
  const judged = events
    .filter((e) => e.type === 'ticket.step-judged' && e.at >= since)
    .map((e) => e.payload as BoardEventMap['ticket.step-judged'])
  const line = (p: BoardEventMap['ticket.step-judged']) =>
    `- ${p.id} step ${p.step} — ${p.action}${p.card ? `: #${p.card} says "${p.quote}"` : ''}${p.why ? ` — ${p.why}` : ''}`
  const changed = judged.filter((p) => p.action === 'rewritten' || p.action === 'dropped')
  // #val-heldout-judge-wrong-test: each test that was written again, with what its one run saw.
  const repaired = events
    .filter((e) => e.type === 'ticket.step-repaired' && e.at >= since)
    .map((e) => e.payload as BoardEventMap['ticket.step-repaired'])
    .map((p) => `- ${p.id} step ${p.step} — ${REPAIR_RESULT[p.result]}`)
  // The ticket of such a step merged with the fault: its follow-up is named here.
  const filed = judged.filter((p) => p.followUp)
  const other = judged.filter((p) => p.action === 'test' || p.action === 'environment' || p.action === 'unjudged')
  return [
    ...(filed.length
      ? ['## Held-out product faults filed by a build', '', ...filed.map((p) => `${line(p)} — follow-up ${p.followUp}`), '']
      : []),
    ...(changed.length ? ['## Held-out steps the judge rewrote or dropped', '', ...changed.map(line), ''] : []),
    ...(other.length ? ['## Held-out steps the judge did not count against the code', '', ...other.map(line), ''] : []),
    ...(repaired.length ? ['## Held-out tests written again', '', ...repaired, ''] : []),
  ]
}

export function digestOf(o: {
  run: string
  tickets: Ticket[]
  events: BoardEvent[]
  passes: PassFacts[]
  heldout?: BoardEventMap['ticket.heldout']
  /** What waits behind each parked ticket. */
  behind: (id: string) => string[]
  /** The card review of the run's proposals, when the run proposed any (#build-run-review). */
  review?: ReviewOutcome
}): Digest {
  const ids = new Set(o.tickets.map((t) => t.id))
  const mine = o.events.filter((e) => ids.has((e.payload as { id?: string }).id ?? '') || (e.payload as { run?: string }).run === o.run)
  const cost = new Map<string, number>()
  const stamps = new Set<string>()
  for (const e of mine) {
    if (e.type === 'ticket.build.ended') {
      const p = e.payload as BoardEventMap['ticket.build.ended']
      cost.set(p.id, (cost.get(p.id) ?? 0) + (p.costUsd ?? 0))
    }
    const s = (e.payload as { stamp?: Stamp }).stamp
    if ((e.type === 'run.started' || e.type === 'ticket.build.started') && s) stamps.add(stampLabel(s))
  }
  // A ticket id can repeat across boards: only the passes since this board planned the run's
  // first ticket are this run's.
  const since =
    mine
      .filter((e) => e.type === 'ticket.planned')
      .map((e) => e.at)
      .sort()[0] ?? ''
  const merged = o.tickets.filter((t) => t.column === 'done')
  const parked = o.tickets.filter((t) => t.column === 'blocked' && t.heldBy === 'stuck')
  const waiting = o.tickets.filter((t) => t.column !== 'done' && !parked.includes(t))
  const all = o.tickets.flatMap((t) => t.decisions)
  const questions = all.filter((d) => d.blocking && !d.superseded)
  // #val-heldout-own-leaves: a question on a held-out step decides nothing.
  const decisions = all.filter((d) => !isStepQuestion(d))
  const passes = o.passes.filter((p) => ids.has(p.ticket) && p.at >= since)
  const red = passes.filter((p) => !p.green)
  const charged = red.filter((p) => p.failureRecord?.charged !== false)
  const repeats = passes.filter((p) => p.rung)
  const masked = [...new Set(passes.flatMap((p) => (Array.isArray(p.masked) ? (p.masked as string[]) : [])))]
  // #val-heldout-own-rerun: each own held-out step green only on its second run, with its passes.
  const flakySteps = new Map<string, string[]>()
  for (const p of passes)
    for (const id of p.flakySteps ?? [])
      flakySteps.set(`${p.ticket} step ${id}`, [...(flakySteps.get(`${p.ticket} step ${id}`) ?? []), `pass ${p.pass}`])
  // #val-heldout-notrun-before-merge: each own held-out step a green pass left not run after its
  // extra try, with the pass that merged without it.
  const notRunSteps = passes
    .filter((p) => p.green)
    .flatMap((p) => (p.notRunSteps ?? []).map((id) => `- ${p.ticket} step ${id} — pass ${p.pass}`))
  const total = [...cost.values()].reduce((a, b) => a + b, 0)
  const classes = new Map<string, number>()
  for (const p of red) {
    const c = p.failureRecord?.class ?? 'unclassified'
    classes.set(c, (classes.get(c) ?? 0) + 1)
  }
  // #build-budget-money: the tickets over the line, and how many of them merged anyway.
  const over = new Set(mine.filter((e) => e.type === 'ticket.over-budget' && e.at >= since).map((e) => (e.payload as { id: string }).id))
  const overMerged = merged.filter((t) => over.has(t.id)).length
  const ticketLine = (t: Ticket) => `- ${t.id} ${t.title} — ${t.passes} pass${t.passes === 1 ? '' : 'es'}, ${money(cost.get(t.id) ?? 0)}`

  const lines = [
    `# Run ${o.run}`,
    '',
    `${merged.length} merged, ${parked.length} parked, ${waiting.length} waiting, ${decisions.length} decision${decisions.length === 1 ? '' : 's'} made by agents${questions.length ? `, ${questions.length} open question${questions.length === 1 ? '' : 's'}` : ''}. Cost ${money(total)}. Pipeline ${[...stamps].join(', ') || 'unstamped'}.`,
    '',
  ]
  if (questions.length) {
    lines.push('## Questions only you can answer', '', ...questions.map((d) => `- ${d.ticket}: ${d.question}`), '')
  }
  if (parked.length) {
    lines.push(
      '## Parked',
      '',
      ...parked.map((t) => {
        const w = o.behind(t.id)
        return `- ${t.id} ${t.title} — ${t.reason ?? 'stuck'}${w.length ? `; ${w.length} ticket(s) wait on it: ${w.join(', ')}` : ''}`
      }),
      '',
    )
  }
  lines.push(...monitorLines(o.events, o.run))
  lines.push(...reviewLines(o.review))
  // #build-run-review: a decision the review did not close is never lost from sight.
  const open = decisions.filter(needsCard)
  if (open.length)
    lines.push(
      '## Decisions with no card and no reason',
      '',
      `${open.length} decision(s) have no card and no reason. The next end of the run reviews them: ${open.map(decisionRef).join(', ')}.`,
      '',
    )
  lines.push(
    `## Decisions the agents made`,
    '',
    ...(decisions.length ? decisions.map((d) => `- ${d.ticket} ${d.decision}: ${decisionLine(d)}${outcomeOf(d)}`) : ['None.']),
    '',
  )
  if (merged.length) lines.push('## Merged', '', ...merged.map(ticketLine), '')
  if (waiting.length)
    lines.push(
      '## Not built',
      '',
      ...waiting.map((t) => `- ${t.id} ${t.title} — ${t.column}${t.openBlockers.length ? `, waits on ${t.openBlockers.join(', ')}` : ''}`),
      '',
    )
  if (masked.length)
    lines.push(
      '## Tests that merged red',
      '',
      'Each was red on the base commit too, under the same load, so no ticket answered for it.',
      '',
      ...masked.map((m) => `- ${m}`),
      '',
    )
  if (flakySteps.size)
    lines.push(
      '## Flaky held-out steps',
      '',
      'Each was red, then green when its test ran once more on the same candidate, so its pass went on. A fault that shows in one run of two can merge.',
      '',
      ...[...flakySteps].map(([step, at]) => `- ${step} — ${at.join(', ')}`),
      '',
    )
  if (notRunSteps.length)
    lines.push(
      '## Held-out steps not run before the merge',
      '',
      "Each step's test writer could not run it on the green candidate, nor on one more try before the merge, so the ticket merged without it.",
      '',
      ...notRunSteps,
      '',
    )
  lines.push(...judgedLines(mine, since))
  lines.push('## Held-out evidence', '')
  if (!o.heldout) lines.push('No held-out run on the last merge.', '')
  else {
    lines.push(
      o.heldout.green
        ? 'Every step ran green on the last merge.'
        : `${o.heldout.failed?.length ?? 0} step(s) red and ${o.heldout.binderErrors?.length ?? 0} not run on the last merge.`,
      '',
    )
    // #val-heldout-final-sort: the final run's red steps by the error they share, each with its cause.
    if (o.heldout.groups?.length) lines.push(...groupLines(o.heldout.groups))
    else for (const f of o.heldout.failed ?? []) lines.push(`- red: ${f}`)
    for (const f of o.heldout.binderErrors ?? []) lines.push(`- not run: ${f}`)
    // #val-heldout-final-followup: the follow-ups this run's product groups filed.
    if (o.heldout.followUps?.length) lines.push('', `Follow-ups filed for the product defects: ${o.heldout.followUps.join(', ')}`)
    lines.push('')
  }
  lines.push(
    '## Measures',
    '',
    `- passes: ${passes.length}, red ${red.length}, charged ${charged.length}`,
    `- red passes by class: ${[...classes].map(([c, n]) => `${c} ${n}`).join(', ') || 'none'}`,
    `- passes that repeated an earlier tree and failure: ${repeats.length}`,
    `- cost per merged ticket: ${merged.length ? money(total / merged.length) : 'n/a'}`,
    `- tickets over budget: ${over.size}${over.size ? `, ${overMerged} of them merged` : ''}`,
    '',
  )
  return { text: lines.join('\n'), merged: merged.length, parked: parked.length, decisions: decisions.length, questions: questions.length }
}
