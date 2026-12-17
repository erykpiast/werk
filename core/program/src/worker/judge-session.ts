import { endedOffline, failureText, type Finding, parseFindings, REVIEWER_TOOLS, reviewFailure, type StepResult } from '@werk/build'
import { runAgent } from './agent.ts'
import type { PassContext } from './pass-steps.ts'

const NO_TOKENS = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }

export interface JudgeSession {
  /** The id of the step in the pipeline log, its kind and its label. */
  id: string
  kind: 'review' | 'visual'
  label: string
  /** The role of the agent, and the words the failure names it by. */
  role: 'reviewer' | 'visual-judge'
  judge: string
  prompt: string
  /** The suffix of the session's log. */
  logSuffix: string
}

export interface JudgeAnswer {
  /** The findings of the answer, or undefined when the session broke. */
  findings?: Finding[]
  /** The pass's result, when the answer fails it. */
  red?: StepResult
}

/**
 * Runs one read-only judge session as a step of its own, with its own wall time and cost, and reads its findings. A session that breaks is a judge defect, which costs the
 * ticket no pass. Only a finding of severity CRITICAL or HIGH fails the pass (#pipe-review-severity); the findings of every severity go on the step's record.
 */
export async function judgeSession(context: PassContext, session: JudgeSession, afterFailure = ''): Promise<JudgeAnswer> {
  const { client } = context
  await client.stepStart(session.id, session.kind, session.label, context.step)
  const started = Date.now()
  const agent = await runAgent({
    role: session.role,
    allowedTools: REVIEWER_TOOLS,
    permissionMode: 'dontAsk',
    harness: context.harness,
    runner: context.runner,
    cwd: context.cwd,
    env: context.env,
    prompt: session.prompt,
    tag: `${context.logBase.split('/').at(-1)}`,
    log: `${context.logBase}.${session.logSuffix}.jsonl`,
    signal: context.signal,
    overseer: context.overseer,
  })
  const cost = { usd: agent.costUsd, tokens: NO_TOKENS }
  if (!agent.ok) {
    const offline = endedOffline(context.connection(), agent.error === undefined ? {} : { error: agent.error })
    await client.stepEnd(session.id, {
      wallMs: Date.now() - started,
      result: 'red',
      gate: session.kind,
      cause: offline ? 'offline' : 'judge-defect',
      cost,
    })
    return {
      red: {
        result: 'red',
        failure: failureText(
          session.judge,
          `its session ended without an answer: ${agent.error ?? 'no result'}. The pass is judged again from its first step.`,
        ),
        class: 'judge-defect',
        ...(offline ? { offline: true } : {}),
      },
    }
  }
  const findings = parseFindings(agent.text)
  const failed = reviewFailure(session.judge, findings)
  await client.stepEnd(session.id, {
    wallMs: Date.now() - started,
    result: failed ? 'red' : 'green',
    ...(failed ? { gate: session.kind, cause: 'judge' } : {}),
    cost,
    detail: { kind: 'transcript', text: agent.text },
  })
  if (!failed) return { findings }
  return { findings, red: { result: 'red', failure: `${failed.failure}${afterFailure}`, class: 'judge', lines: failed.lines } }
}
