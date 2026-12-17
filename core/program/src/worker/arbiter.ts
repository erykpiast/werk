import {
  ARBITER_ROLE,
  ARBITER_TOOLS,
  type Dispute,
  decideRequestOf,
  disputeArbiterPrompt,
  firstOptionRequest,
  type GapAnswer,
  type GapQuestion,
  gapArbiterPrompt,
  parseGapAnswers,
  parseRulings,
  type RulingAnswer,
} from '@werk/build'
import type { Decision } from '@werk/board'
import { runAgent } from './agent.ts'
import { CoreGone } from './client.ts'
import type { PassContext } from './pass-steps.ts'

const NO_TOKENS = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }

/** What an arbiter session gave: its text, or nothing when the session broke, and what it cost. */
async function session(
  context: PassContext,
  cause: 'gap' | 'dispute',
  round: number,
  prompt: string,
  parent: string,
): Promise<{ text?: string; cost: number }> {
  const { client } = context
  const id = `${parent}.arbiter-${cause}${round}`
  await client.stepStart(id, 'agent', `arbiter for a ${cause}, pass ${context.pass}`, parent)
  const started = Date.now()
  const agent = await runAgent({
    role: ARBITER_ROLE,
    allowedTools: ARBITER_TOOLS,
    permissionMode: 'dontAsk',
    harness: context.harness,
    runner: context.runner,
    cwd: context.cwd,
    env: context.env,
    prompt,
    tag: `${context.logBase.split('/').at(-1)}`,
    log: `${context.logBase}.arbiter-${cause}${round}.jsonl`,
    signal: context.signal,
    overseer: context.overseer,
  })
  await client.stepEnd(id, {
    wallMs: Date.now() - started,
    result: agent.ok ? 'green' : 'red',
    ...(agent.ok ? {} : { gate: 'arbiter', cause: 'judge-defect' }),
    cost: { usd: agent.costUsd, tokens: NO_TOKENS },
  })
  return { cost: agent.costUsd, ...(agent.ok ? { text: agent.text } : {}) }
}

const base = (context: PassContext, decisions: Decision[]) => ({
  ticket: context.brief.text,
  brief: { whatToBuild: context.brief.whatToBuild, criteria: context.brief.criteria, stories: context.brief.stories, closure: context.brief.closure },
  decisions,
})

export interface GapOutcome {
  /** One line for each question that got a decision, for the next builder pass. */
  answered: string[]
  /** The question that ends the build, when the arbiter could not rank its options (#build-arbiter). */
  blocked?: { question: string; why: string }
  /** The questions that no readable answer closed, after the arbiter was asked twice. The next pass decides them itself. */
  unanswered: GapQuestion[]
  cost: number
}

/**
 * The arbiter answers the gaps that the grader marked as needing a decision (#build-arbiter). One start counts for the gap. Each decision goes to the board through the same operation that a
 * builder uses, so the next pass and every later grader hold to it. A question with no readable answer is asked once more. A question that no option can be ranked for ends the build on it the first time
 * for the ticket, and the second time the first option the arbiter named stands.
 */
export async function arbitrateGaps(context: PassContext, gaps: GapQuestion[], decisions: Decision[], parent: string): Promise<GapOutcome> {
  const { client } = context
  await client.record({ type: 'board:arbiter-started', id: context.ticket, cause: 'gap', pass: context.pass })
  const outcome: GapOutcome = { answered: [], unanswered: [], cost: 0 }
  let open = gaps
  const blocks = (await client.ticket(context.ticket)).blocks
  let stopped = false
  for (let round = 1; round <= 2 && open.length > 0 && !stopped; round++) {
    const asked = await session(
      context,
      'gap',
      round,
      gapArbiterPrompt({ ...base(context, decisions), gaps: open, ...(round === 2 ? { reask: true } : {}) }),
      parent,
    )
    outcome.cost += asked.cost
    const answers = new Map<string, GapAnswer>()
    for (const answer of parseGapAnswers(asked.text ?? '')) if (!answers.has(answer.item)) answers.set(answer.item, answer)
    const left: GapQuestion[] = []
    for (const gap of open) {
      const answer = answers.get(gap.item)
      if (!answer) {
        left.push(gap)
        continue
      }
      if (answer.kind === 'decided') {
        const request = decideRequestOf(answer)
        const done = await decide(context, request)
        if (done === undefined)
          outcome.answered.push(`- ${gap.item}: ${answer.rule} The arbiter recorded this as a decision of the run. Build on it.`)
        else left.push(gap)
        continue
      }
      // The arbiter cannot rank the options. The first time for the ticket the build ends on the question; the second time the first named option stands.
      const second = blocks >= 1 ? firstOptionRequest(answer, context.brief.cards[0]?.id ?? '') : undefined
      if (second !== undefined && (await decide(context, second)) === undefined) {
        outcome.answered.push(
          `- ${gap.item}: ${second.rule} The arbiter could not rank the options twice, so the first option it named stands. Build on it.`,
        )
        continue
      }
      const question = answer.question === '' ? gap.gap : answer.question
      await client.record({
        type: 'board:arbiter-blocked',
        id: context.ticket,
        question,
        why: answer.why === '' ? 'the arbiter named no reason' : answer.why,
      })
      outcome.blocked = { question, why: answer.why }
      stopped = true
      break
    }
    open = left
  }
  outcome.unanswered = stopped ? [] : open
  return outcome
}

/** Records a decision. It returns undefined when the core took it, and the reason when the core refused it. */
async function decide(context: PassContext, request: ReturnType<typeof decideRequestOf>): Promise<string | undefined> {
  try {
    await context.client.decide({ ticket: context.ticket, ...request })
    return undefined
  } catch (error) {
    if (error instanceof CoreGone) throw error
    return (error as Error).message
  }
}

export interface DisputeOutcome {
  rulings: RulingAnswer[]
  cost: number
}

/**
 * The arbiter rules once on the grader lines that a builder called wrong and the grader holds again (#build-dispute). A ruling goes on the board with its reason, and it binds the run.
 * A line that the arbiter does not rule on stays as it was.
 */
export async function arbitrateDispute(context: PassContext, disputes: Dispute[], decisions: Decision[], parent: string): Promise<DisputeOutcome> {
  const { client } = context
  await client.record({ type: 'board:arbiter-started', id: context.ticket, cause: 'dispute', pass: context.pass })
  const asked = await session(context, 'dispute', 1, disputeArbiterPrompt({ ...base(context, decisions), disputes }), parent)
  const names = new Set(disputes.map((d) => d.item))
  const rulings = parseRulings(asked.text ?? '').filter((r) => names.has(r.item))
  if (rulings.length > 0) await client.record({ type: 'board:ruled', id: context.ticket, rulings })
  return { rulings, cost: asked.cost }
}
