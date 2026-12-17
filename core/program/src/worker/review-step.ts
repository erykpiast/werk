import { blocks, findingText, REVIEW_LIMIT, reviewerPrompt, type StepResult } from '@werk/build'
import { diffOf } from './grade-step.ts'
import { judgeSession } from './judge-session.ts'
import { type PassContext, passSteps } from './pass-steps.ts'

/**
 * The review step (#pipe-review): one fresh agent with the role reviewer and the read tools only, which reads the diff once for every quality area
 * (#pipe-review-one-session). A build reviews twice at most: after the second review the step starts no agent, and the blocking findings of that review stand as advice
 * on the record (#pipe-review-limit).
 */
async function reviewStep(context: PassContext): Promise<StepResult> {
  const { client, reviews } = context
  const id = `${context.step}.review`
  if (reviews.done >= REVIEW_LIMIT) {
    if (reviews.advice !== '') {
      await client.stepStart(id, 'review', `review of pass ${context.pass}: advice only`, context.step)
      await client.stepEnd(id, {
        wallMs: 0,
        result: 'green',
        detail: { kind: 'transcript', text: `Advice, which blocks nothing:\n${reviews.advice}` },
      })
      reviews.advice = ''
    }
    return { result: 'green' }
  }
  const answer = await judgeSession(context, {
    id,
    kind: 'review',
    label: `review of pass ${context.pass}`,
    role: 'reviewer',
    judge: 'the reviewer',
    prompt: reviewerPrompt({ whatToBuild: context.brief.whatToBuild, diff: diffOf(context) }),
    logSuffix: 'review',
  })
  // A session that broke read nothing, so it is not one of the build's reviews.
  if (answer.findings === undefined) return answer.red as StepResult
  reviews.done++
  reviews.advice = answer.findings.filter(blocks).map(findingText).join('\n')
  return answer.red ?? { result: 'green' }
}

passSteps.register({ name: 'review', rank: 30, run: reviewStep })
