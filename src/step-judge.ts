/**
 * The judge of red held-out steps: it asks the arbiter, then does what the ruling says. See
 * #val-heldout-own-leaves and #val-heldout-final-sort.
 *
 * A ticket's build and the final run both call it. A product fault goes into a follow-up ticket. A step that a card
 * rules out goes to the step author, who rewrites or drops it. Where no card settles the step, the
 * judge picks an answer, which goes to the board as a decision of the run; its pick rewrites a step
 * and never drops one. What it cannot rank or cannot undo goes to the person, on the step's ticket.
 * A faulty test is written again with the judge's reason and runs once, one time for one text of
 * a step (#val-heldout-judge-wrong-test). The pipeline's board gets a line for each, which the run
 * digest reads.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { askArbiter } from './arbiter.ts'
import { appendBoard, foldBoard, readBoard } from './board.ts'
import type { Session } from './build.ts'
import { isStepQuestion, nextDecisionId } from './decisions.ts'
import { stateOf } from './heldout-evidence.ts'
import { dropBound, readJudged, recordJudged, rewriteStep } from './heldout.ts'
import { stepName, stepPrint } from './heldout-text.ts'
import type { Step, StepVerdict } from './heldout-text.ts'
import { REPORT_FILE } from './build-prompt.ts'
import { runGit } from './prototype.ts'
import { cardFile, isDecidedCard, judgePrompt, parseRuling, repairDue } from './step-judge-text.ts'
import type { Judged, JudgedAction, JudgePick, Ruling } from './step-judge-text.ts'
import type { ParsedTicket } from './ticket.ts'
import type { Graph, GraphNode } from './types.ts'

export type Judge = {
  cwd: string
  run: string
  boardPath: string
  graph: () => Graph
  /** What the step author reads for a ticket; undefined when its file cannot be read. */
  brief: (ticket: string) => { ticket: ParsedTicket; stories: string[]; cards: GraphNode[] } | undefined
  timeoutMs: number
  silenceMs: number
  sessionDir: string
  signal?: AbortSignal
  pipelinePath?: string
}

export type Settled = {
  action: JudgedAction
  ruling?: Judged
  /** The rewritten step, for `rewritten`. */
  step?: Step
  /** The judge's reason, when the step's test is to be written again (`repairScripts`). */
  repair?: string
  /** What the step author's session cost. The judge's own session is counted by `session`. */
  costUsd: number
}

/** The report of the builder in a pass's report folder, when it wrote one. */
export function reportText(dir: string | undefined): string | undefined {
  const file = dir && join(dir, REPORT_FILE)
  return file && existsSync(file) ? readFileSync(file, 'utf8') : undefined
}

/** The commits that came between the commit a step was last green on and `tip`, with the files of
 *  each. Undefined when git cannot list them. */
export async function commitsSince(repo: string, from: string, tip: string): Promise<string | undefined> {
  const log = await runGit(repo, ['log', '--no-merges', '--format=%h %s', '--name-only', `${from}..${tip}`])
  return log.code === 0 && log.stdout.trim() ? log.stdout.trim() : undefined
}

/** Every decided card of the map as a file in a folder of its own. A judge's session reads only
 *  its worktree and the folders it is given (#pipe-judge-read-only), and the map is in neither. */
function writeCards(graph: Graph): string {
  const dir = mkdtempSync(join(tmpdir(), 'werk-judge-cards-'))
  for (const n of graph.nodes.values()) {
    if (!isDecidedCard(n)) continue
    const { name, text } = cardFile(n)
    writeFileSync(join(dir, name), text)
  }
  return dir
}

/** Ask the judge about one red step. A quote that is not in its card, or a question with no
 *  words, is refused and asked again. After two refused answers the step goes to the person,
 *  because no card is shown to rule it out. Undefined when no session answered. */
async function ask(j: Judge, session: Session, name: string, prompt: string): Promise<Ruling | undefined> {
  const cardOf = (id: string) => {
    const n = j.graph().nodes.get(id)
    return n && isDecidedCard(n) ? n : undefined
  }
  let refused: { refused: string; why: string } | undefined
  const r = await askArbiter<Ruling>(
    session,
    name,
    prompt,
    (text) => {
      const x = parseRuling(text, cardOf)
      if (!('refused' in x)) return { answer: x }
      refused = x
      return { refused: x.refused }
    },
    (why) => `${prompt}\n\nYour earlier answer was refused: ${why}. Answer again.`,
  )
  if (r || !refused?.why) return r
  return {
    verdict: 'question',
    why: `${refused.why} (${refused.refused}, so the answer does not stand)`,
    question: 'Is this held-out step right, and if it is not, which card says so?',
  }
}

/** Judge one red step and act on the ruling. */
export async function settleStep(
  j: Judge,
  o: {
    step: Step
    output: string
    session: Session
    /** Names the judge's session, and is unique in its folder. */
    label: string
    report?: string
    since?: string
    pass?: number
    /** Files the follow-up for a product fault and returns its id. Set by a ticket's build; the
     *  final run files its follow-ups by group. */
    followUp?: (step: Step) => string | undefined
  },
): Promise<Settled> {
  const { step } = o
  const before = readJudged(j.cwd, j.run)[stepPrint(step)]
  const brief = j.brief(step.ticket)
  let costUsd = 0
  const done = (action: JudgedAction, ruling: Partial<Ruling> & { why: string }, next?: Step): Settled => {
    // Filed before it is recorded, so a record of a follow-up always has its ticket.
    const followUp = action === 'product' ? o.followUp?.(step) : undefined
    const judged: Judged = { ...ruling, id: step.id, action, ...(followUp ? { followUp } : {}) }
    recordJudged(j.cwd, j.run, step, {
      ...judged,
      ...(before?.fromRewrite ? { fromRewrite: true } : {}),
      ...(before?.repaired ? { repaired: true } : {}),
    })
    // A verdict replaces the step's open question; a new question is dealt with where it is asked.
    if (ruling.verdict && ruling.verdict !== 'question') closeQuestions(j, step, ruling.why)
    if (next) recordJudged(j.cwd, j.run, next, { id: next.id, action: 'rewritten', why: ruling.why, fromRewrite: true })
    appendBoard(
      'ticket.step-judged',
      {
        id: step.ticket,
        step: stepName(step),
        action,
        ...(ruling.verdict ? { verdict: ruling.verdict } : {}),
        why: ruling.why,
        ...(ruling.card ? { card: ruling.card } : {}),
        ...(ruling.quote ? { quote: ruling.quote } : {}),
        ...(followUp ? { followUp } : {}),
      },
      { path: j.boardPath },
    )
    console.error(`  judge: ${stepName(step)}: ${action}${ruling.why ? ` — ${ruling.why}` : ''}`)
    return { action, ruling: judged, ...(next ? { step: next } : {}), costUsd }
  }

  const judge = async (cards: GraphNode[]): Promise<Ruling | undefined> => {
    const dir = writeCards(j.graph())
    try {
      return await ask(
        j,
        (name, prompt, tools, extra) => o.session(name, prompt, tools, { ...extra, dirs: [...(extra.dirs ?? []), dir] }),
        `judge-${o.label}-${step.id}`,
        judgePrompt({
          name: stepName(step),
          text: step.text,
          output: o.output,
          cards,
          cardsDir: dir,
          decisions: decided(j).map((d) => d.rule),
          ...(o.report ? { report: o.report } : {}),
          ...(o.since ? { since: o.since } : {}),
        }),
      )
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }
  const ruling = brief && (await judge(brief.cards))
  // A stopped run judged nothing: it records nothing.
  if (j.signal?.aborted) return { action: 'unjudged', costUsd }
  if (!brief || !ruling) return done('unjudged', { why: 'the judge gave no answer that could be read' })

  // Recorded before the action, so the builder of a follow-up holds to it.
  if (ruling.pick) decide(j, step, ruling.pick, ruling.why, brief.cards, o.pass)

  if (ruling.verdict === 'step') {
    const kept = (why: string) => done('unjudged', { ...ruling, why: `${ruling.why} ${why}` })
    // A step that was rewritten once and is still ruled out goes, so no step is rewritten for ever.
    // Only a quoted card drops a step: the judge's own pick is not reason enough.
    if (before?.fromRewrite)
      return ruling.pick ? kept('The step was rewritten once, and a pick of the judge drops no step.') : done('dropped', ruling)
    const r = await rewriteStep(j.cwd, {
      ...j,
      step,
      brief: ruling.card ? withCard(brief, j.graph().nodes.get(ruling.card)) : brief,
      ...(ruling.pick ? { rule: ruling.pick.rule } : { card: ruling.card, quote: ruling.quote }),
      why: ruling.why,
    })
    costUsd += r.costUsd
    if (r.error) return kept(`The step was not rewritten: ${r.error}`)
    if (r.step) return done('rewritten', ruling, r.step)
    return ruling.pick ? kept('The step author found nothing to check, and a pick of the judge drops no step.') : done('dropped', ruling)
  }
  if (ruling.verdict === 'question') {
    // One open question for a step, however often it is red again.
    if (!closeQuestions(j, step, ruling.why, ruling.question)) askPerson(j, step, ruling, brief.cards, o.pass)
    return done('question', ruling)
  }
  // A new test is written for the step: now, or by the next held-out run.
  if (ruling.verdict === 'test') dropBound(j.cwd, j.run, [step.id])
  const settled = done(ruling.verdict, ruling)
  return repairDue(before, ruling.verdict) ? { ...settled, repair: ruling.why } : settled
}

/** A step whose test the judge found wrong, with the judge's reason. */
export type Repair = { step: Step; why: string }

/** A held-out run that writes the tests of `steps` again with `reasons`, by step id, and runs
 *  each once. */
export type RepairRun = (
  steps: Step[],
  label: string,
  reasons: Record<string, string>,
) => Promise<{ verdicts: StepVerdict[]; costUsd: number }>

/** #val-heldout-judge-wrong-test: write the tests of these steps again, one time for each text of
 *  a step. The step text stays. The board gets the result of each, which the run digest lists. */
export async function repairScripts(
  j: Pick<Judge, 'cwd' | 'run' | 'boardPath' | 'signal'>,
  repairs: Repair[],
  label: string,
  run: RepairRun,
): Promise<{ verdicts: StepVerdict[]; costUsd: number }> {
  for (const { step } of repairs) {
    const before = readJudged(j.cwd, j.run)[stepPrint(step)]
    // Recorded before the session, so a session that dies still used the step's one repair.
    if (before) recordJudged(j.cwd, j.run, step, { ...before, repaired: true })
  }
  dropBound(
    j.cwd,
    j.run,
    repairs.map((r) => r.step.id),
  )
  const out = await run(
    repairs.map((r) => r.step),
    label,
    Object.fromEntries(repairs.map((r) => [r.step.id, r.why])),
  )
  // A stopped run judged nothing: it records nothing.
  if (j.signal?.aborted) return out
  for (const v of out.verdicts) {
    const r = repairs.find((x) => x.step.id === v.id)
    if (!r) continue
    const result = stateOf(v)
    appendBoard(
      'ticket.step-repaired',
      { id: r.step.ticket, step: stepName(r.step), result: result as 'pass' | 'fail' | 'not-run', why: r.why, detail: v.detail },
      { path: j.boardPath },
    )
    console.error(`  test written again: ${stepName(r.step)}: ${result}`)
  }
  return out
}

const withCard = <T extends { cards: GraphNode[] }>(brief: T, card: GraphNode | undefined): T =>
  !card || brief.cards.some((c) => c.id === card.id) ? brief : { ...brief, cards: [...brief.cards, card] }

/** How a decision about a step begins: it names the step on the board. */
const about = (step: Step) => `Held-out step ${stepName(step)}: `

/** Records that the step's open questions are replaced, but for one that already asks `keep`.
 *  True when that one stays. */
function closeQuestions(j: Judge, step: Step, why: string, keep?: string): boolean {
  let kept = false
  for (const d of foldBoard(readBoard(j.boardPath)).tickets.get(step.ticket)?.decisions ?? []) {
    if (!isStepQuestion(d) || d.superseded !== undefined || !d.question.startsWith(about(step))) continue
    if (!kept && d.rule === keep) kept = true
    else appendBoard('ticket.decision.superseded', { id: step.ticket, decision: d.decision, why }, { path: j.boardPath })
  }
  return kept
}

/** What agents of this run decided so far. A question on a held-out step decides nothing. */
const decided = (j: Judge) =>
  [...foldBoard(readBoard(j.boardPath)).tickets.values()]
    .filter((t) => t.run === j.run)
    .flatMap((t) => t.decisions)
    .filter((d) => !isStepQuestion(d))

/** The judge's pick as a decision of the run, on the step's ticket: the end-of-run review reads it
 *  with the others (#build-run-review), and the builders hold to it. One for each rule. */
function decide(j: Judge, step: Step, pick: JudgePick, why: string, cards: GraphNode[], pass: number | undefined): void {
  if (decided(j).some((d) => d.rule === pick.rule)) return
  const made = foldBoard(readBoard(j.boardPath)).tickets.get(step.ticket)?.decisions ?? []
  appendBoard(
    'ticket.decision',
    {
      id: step.ticket,
      decision: nextDecisionId(made),
      ...pick,
      question: `${about(step)}${pick.question}`,
      reason: why,
      by: 'arbiter',
      source: 'heldout',
      cards: cards.slice(0, 1).map((c) => c.id),
      ...(pass ? { pass } : {}),
    },
    { path: j.boardPath },
  )
}

/** The question on a held-out step, on the step's ticket: the run digest puts it first. */
function askPerson(j: Judge, step: Step, ruling: Ruling, cards: GraphNode[], pass: number | undefined): void {
  const made = foldBoard(readBoard(j.boardPath)).tickets.get(step.ticket)?.decisions ?? []
  appendBoard(
    'ticket.decision',
    {
      id: step.ticket,
      decision: nextDecisionId(made),
      question: `${about(step)}${ruling.question}`,
      rule: ruling.question!,
      options: ruling.options ?? [],
      chosen: '',
      reason: ruling.why,
      by: 'arbiter',
      source: 'heldout',
      cards: cards.slice(0, 1).map((c) => c.id),
      blocking: true,
      ...(pass ? { pass } : {}),
    },
    { path: j.boardPath },
  )
}
