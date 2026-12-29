/**
 * The judge of red held-out steps: it asks the arbiter, then does what the ruling says. See
 * #val-heldout-own-leaves and #val-heldout-final-sort.
 *
 * A ticket's build and the final run both call it. A product fault goes into a follow-up ticket. A step that a card
 * rules out goes to the step author, who rewrites or drops it. A question goes to the person, on
 * the step's ticket. A faulty test is written again by the next run. The pipeline's board gets a
 * line for each, which the run digest reads.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { askArbiter } from './arbiter.ts'
import { appendBoard, foldBoard, readBoard } from './board.ts'
import type { Session } from './build.ts'
import { nextDecisionId } from './decisions.ts'
import { dropBound, readJudged, recordJudged, rewriteStep } from './heldout.ts'
import { stepName, stepPrint } from './heldout-text.ts'
import type { Step } from './heldout-text.ts'
import { REPORT_FILE } from './build-prompt.ts'
import { runGit } from './prototype.ts'
import { judgePrompt, parseRuling } from './step-judge-text.ts'
import type { Judged, JudgedAction, Ruling } from './step-judge-text.ts'
import type { ParsedTicket } from './ticket.ts'
import type { Graph, GraphNode } from './types.ts'

export type Judge = {
  cwd: string
  run: string
  boardPath: string
  /** The map log, where the judge reads a card that the step's ticket does not cite. */
  logPath: string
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

/** Ask the judge about one red step. A quote that is not in its card, or a question with no
 *  words, is refused and asked again. After two refused answers the step goes to the person,
 *  because no card is shown to rule it out. Undefined when no session answered. */
async function ask(j: Judge, session: Session, name: string, prompt: string): Promise<Ruling | undefined> {
  const cardOf = (id: string) => {
    const n = j.graph().nodes.get(id)
    return n?.kind === 'card' && !n.proposed && n.status === 'decided' ? n : undefined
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
    why: `${refused.why} (${refused.refused}, so no card is shown to rule the step out)`,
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
    recordJudged(j.cwd, j.run, step, { ...judged, ...(before?.fromRewrite ? { fromRewrite: true } : {}) })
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

  const ruling =
    brief &&
    (await ask(
      j,
      o.session,
      `judge-${o.label}-${step.id}`,
      judgePrompt({
        name: stepName(step),
        text: step.text,
        output: o.output,
        cards: brief.cards,
        mapLog: j.logPath,
        ...(o.report ? { report: o.report } : {}),
        ...(o.since ? { since: o.since } : {}),
      }),
    ))
  // A stopped run judged nothing: it records nothing.
  if (j.signal?.aborted) return { action: 'unjudged', costUsd }
  if (!brief || !ruling) return done('unjudged', { why: 'the judge gave no answer that could be read' })

  if (ruling.verdict === 'step') {
    // A step that was rewritten once and is still ruled out goes, so no step is rewritten for ever.
    if (before?.fromRewrite) return done('dropped', ruling)
    const r = await rewriteStep(j.cwd, {
      ...j,
      step,
      brief: withCard(brief, j.graph().nodes.get(ruling.card!)),
      card: ruling.card!,
      quote: ruling.quote!,
      why: ruling.why,
    })
    costUsd += r.costUsd
    if (r.error) return done('unjudged', { ...ruling, why: `${ruling.why} The step was not rewritten: ${r.error}` })
    return r.step ? done('rewritten', ruling, r.step) : done('dropped', ruling)
  }
  if (ruling.verdict === 'question') {
    // One question for one text of a step, however often it is red again.
    if (before?.action !== 'question') askPerson(j, step, ruling, brief.cards, o.pass)
    return done('question', ruling)
  }
  // The next held-out run writes a new test for the step.
  if (ruling.verdict === 'test') dropBound(j.cwd, j.run, [step.id])
  return done(ruling.verdict, ruling)
}

const withCard = <T extends { cards: GraphNode[] }>(brief: T, card: GraphNode | undefined): T =>
  !card || brief.cards.some((c) => c.id === card.id) ? brief : { ...brief, cards: [...brief.cards, card] }

/** The question on a held-out step, on the step's ticket: the run digest puts it first. */
function askPerson(j: Judge, step: Step, ruling: Ruling, cards: GraphNode[], pass: number | undefined): void {
  const made = foldBoard(readBoard(j.boardPath)).tickets.get(step.ticket)?.decisions ?? []
  appendBoard(
    'ticket.decision',
    {
      id: step.ticket,
      decision: nextDecisionId(made),
      question: `Held-out step ${stepName(step)}: ${ruling.question}`,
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
