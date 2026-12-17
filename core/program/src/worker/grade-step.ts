import {
  DIFF_LIMIT,
  GRADER_TOOLS,
  type GradeItem,
  endedOffline,
  failureText,
  gradeFailure,
  gradeItems,
  graderPrompt,
  parseVerdicts,
  PASS_SCORE,
  RECORD_ITEM,
  type StepResult,
  settleGrade,
  smallGaps,
  type Verdict,
} from '@werk/build'
import { arbitrateDispute, arbitrateGaps } from './arbiter.ts'
import { runAgent } from './agent.ts'
import { type PassContext, passSteps } from './pass-steps.ts'
import { gitMust, tipOf } from './repo.ts'

/** The diff of the branch against the main line's tip, cut to the limit. The grader reads the rest with git. */
export function diffOf(context: PassContext): string {
  const tip = tipOf(context.repo, context.main)
  // A failed call must not read as an empty diff: the grader and the reviewer would judge a change they were never shown.
  const diff = gitMust(context.cwd, ['diff', '--no-color', `${tip}...HEAD`])
  if (diff.length <= DIFF_LIMIT) return diff
  return `${diff.slice(0, DIFF_LIMIT)}\n[the diff is cut here: read the rest with git diff ${tip}...HEAD]`
}

/**
 * The grade step (#pipe-grader): a fresh agent with the role grader and the read tools only, which scores the diff against the ticket's criteria, the
 * cards of its closure and its scope. A permission mode that denies every call off the list makes the runtime refuse a write with no ask (#pipe-judge-read-only).
 */
async function gradeStep(context: PassContext): Promise<StepResult> {
  const { client, brief } = context
  const items = gradeItems({ whatToBuild: brief.whatToBuild, criteria: brief.criteria, stories: brief.stories, closure: brief.closure })
  const earlier = context.ledger.grade
  const diff = diffOf(context)
  // The ticket as the board holds it: its waived lines, the cause its builder named, and the card obligation of this build (#build-dispute, #build-card-obligation).
  const board = await client.board()
  const ticket = board.tickets.find((t) => t.id === context.ticket)
  const obligation = board.obligations.filter((o) => o.ticket === context.ticket).at(-1)
  const decisions = context.decisions ?? []
  const gradeStepId = `${context.step}.grade`
  await client.stepStart(gradeStepId, 'grade', `grade of pass ${context.pass}`, context.step)
  const started = Date.now()
  let cost = 0

  const defect = async (why: string, offline = false): Promise<StepResult> => {
    await client.stepEnd(gradeStepId, {
      wallMs: Date.now() - started,
      result: 'red',
      gate: 'grader',
      cause: offline ? 'offline' : 'judge-defect',
      cost: { usd: cost, tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } },
    })
    return {
      result: 'red',
      failure: failureText('the grader', `it gave no verdict that can be read: ${why}. The pass is judged again from its first step.`),
      class: 'judge-defect',
      ...(offline ? { offline: true } : {}),
    }
  }

  // One session answers for some items. It is a fresh agent each time, so a re-ask holds only the items that the first answer left out (#build-judge-reask).
  const ask = async (asked: GradeItem[], round: number, reask: boolean): Promise<{ verdicts: Verdict[] } | { error: string }> => {
    const agentStep = `${gradeStepId}.s${round}`
    await client.stepStart(agentStep, 'agent', `grader pass ${context.pass}${reask ? ' re-ask' : ''}`, gradeStepId)
    const agentStarted = Date.now()
    const agent = await runAgent({
      role: 'grader',
      allowedTools: GRADER_TOOLS,
      permissionMode: 'dontAsk',
      harness: context.harness,
      runner: context.runner,
      cwd: context.cwd,
      env: context.env,
      prompt: graderPrompt({
        brief: brief,
        diff,
        items: asked,
        ...(earlier ? { earlier } : {}),
        ...(reask ? { reask } : {}),
        ...(context.decisions ? { decisions: context.decisions } : {}),
        ...(obligation && !reask ? { obligation: { status: obligation.status, followed: obligation.followed } } : {}),
      }),
      tag: `${context.logBase.split('/').at(-1)}`,
      log: `${context.logBase}.s${round}.jsonl`,
      signal: context.signal,
      overseer: context.overseer,
    })
    cost += agent.costUsd
    await client.stepEnd(agentStep, {
      wallMs: Date.now() - agentStarted,
      result: agent.ok ? 'green' : 'red',
      ...(agent.ok ? {} : { gate: 'grader', cause: 'judge-defect' }),
      cost: { usd: agent.costUsd, tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } },
    })
    if (!agent.ok) return { error: agent.error ?? 'the session ended without a result' }
    return { verdicts: parseVerdicts(agent.text) }
  }

  const first = await ask(items, 1, false)
  if ('error' in first) return defect(first.error, endedOffline(context.connection(), { error: first.error }))
  // The grader's line on the obligation record is advice: it goes to the digest and fails no pass (#build-card-obligation).
  const record = first.verdicts.find((verdict) => verdict.item === RECORD_ITEM)
  if (record && record.score < PASS_SCORE && record.gap !== '')
    await client.record({ type: 'board:advised', id: context.ticket, pass: context.pass, gap: record.gap })
  // An answer with no verdict at all is a judge defect. An answer that leaves out some items is asked once more for those only.
  if (first.verdicts.length === 0) return defect('the answer holds no line of verdict')
  const known = new Set(items.map((item) => item.id))
  let verdicts = first.verdicts.filter((verdict) => known.has(verdict.item))
  const answered = () => new Set(verdicts.map((verdict) => verdict.item))
  const left = items.filter((item) => !answered().has(item.id))
  if (left.length > 0) {
    const second = await ask(left, 2, true)
    // A re-ask that breaks leaves the items out. It costs the ticket nothing, and the first answer stands.
    if (!('error' in second)) verdicts = [...verdicts, ...second.verdicts.filter((verdict) => left.some((item) => item.id === verdict.item))]
  }

  const settle = (waived: ReadonlySet<string>) => settleGrade({ pass: context.pass, items, verdicts, ...(earlier ? { earlier } : {}), waived })
  let { grade, ledger } = settle(new Set(ticket?.waived ?? []))

  // A builder called a grader line wrong and the grader fails the same line again: the arbiter rules once, and a waived line fails the ticket no more (#build-dispute).
  const notes: string[] = []
  const named = ticket?.named
  if (named?.cause === 'false-finding' && named.passes === ticket?.passes) {
    const ruled = new Set((ticket?.rulings ?? []).map((r) => r.item))
    const held = new Map(grade.lines.filter((line) => !line.passed).map((line) => [line.item, line]))
    const disputes = (named.lines ?? [])
      .filter((d) => held.has(d.item) && !ruled.has(d.item))
      .map((d) => ({ ...d, finding: held.get(d.item)?.gap ?? '' }))
    if (disputes.length > 0) {
      const ruling = await arbitrateDispute(context, disputes, decisions, gradeStepId)
      cost += ruling.cost
      const waived = new Set([...(ticket?.waived ?? []), ...ruling.rulings.filter((r) => r.ruling === 'waived').map((r) => r.item)])
      ;({ grade, ledger } = settle(waived))
      for (const r of ruling.rulings)
        notes.push(
          r.ruling === 'waived'
            ? `- ${r.item}: the arbiter waived this finding: ${r.reason} It fails the ticket no more.`
            : `- ${r.item}: the arbiter upheld this finding: ${r.reason} It stays: close it.`,
        )
    }
  }
  context.ledger.grade = ledger
  await client.record({ type: 'board:graded', id: context.ticket, pass: context.pass, lines: ledger.lines, missing: ledger.missing })
  const gate = gradeFailure(grade, items)
  const small = gate && context.lastCounted ? smallGaps(grade, new Set(brief.cards.map((card) => card.id))) : undefined
  if (small) context.record.deferred.push(...small)
  let failed = small ? undefined : gate
  // A gap that needs a decision goes to the arbiter before the next pass. Its answer is a decision of the run, and the next pass builds on it (#build-arbiter).
  const gaps = grade.lines.filter((line) => !line.passed && line.decision).map((line) => ({ item: line.item, gap: line.gap }))
  if (failed && gaps.length > 0) {
    const outcome = await arbitrateGaps(context, gaps, decisions, gradeStepId)
    cost += outcome.cost
    notes.push(...outcome.answered)
    if (outcome.blocked) context.record.blocked = outcome.blocked
    if (outcome.unanswered.length > 0) context.record.unanswered = outcome.unanswered.map((q) => q.gap)
  }
  if (failed && notes.length > 0) failed = { ...failed, failure: `${failed.failure}\n\nThe arbiter ruled before this pass:\n${notes.join('\n')}` }
  await client.stepEnd(gradeStepId, {
    wallMs: Date.now() - started,
    result: failed ? 'red' : 'green',
    ...(failed ? { gate: 'grader', cause: failed.class } : {}),
    cost: { usd: cost, tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } },
  })
  if (!failed) return { result: 'green' }
  return { result: 'red', failure: failed.failure, class: failed.class, lines: failed.lines }
}

passSteps.register({ name: 'grader', rank: 20, run: gradeStep })
