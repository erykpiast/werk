import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { changesScreen, screenshotsOf, type StepResult, visualPrompt } from '@werk/build'
import { diffOf } from './grade-step.ts'
import { judgeSession } from './judge-session.ts'
import { type PassContext, passSteps } from './pass-steps.ts'
import { gitIn, tipOf } from './repo.ts'

function shotsOf(folder: string): string[] {
  try {
    return screenshotsOf(readdirSync(folder)).map((name) => join(folder, name))
  } catch {
    return []
  }
}

/**
 * The visual judge (#pipe-visual-review): a fresh agent with the role visual-judge and the read tools only, which reads the screenshots of the pass's browser tests against the
 * UI principles. It runs only when the diff changes what a screen shows and the pass's folder holds screenshots, and its wall time and cost are a step of their own (#ms-visual-cost).
 */
async function visualStep(context: PassContext): Promise<StepResult> {
  const tip = tipOf(context.repo, context.main)
  const changed = gitIn(context.cwd, ['diff', '--name-only', `${tip}...HEAD`])
    .out.split('\n')
    .filter((path) => path !== '')
  if (!changesScreen(changed)) return { result: 'green' }
  const shots = shotsOf(context.shots)
  if (shots.length === 0) return { result: 'green' }
  const answer = await judgeSession(
    context,
    {
      id: `${context.step}.visual`,
      kind: 'visual',
      label: `visual judge of pass ${context.pass}`,
      role: 'visual-judge',
      judge: 'the visual judge',
      prompt: visualPrompt({ diff: diffOf(context), shots }),
      logSuffix: 'visual',
    },
    `\nThe screenshots are in ${context.shots}: read the one that a finding names.`,
  )
  return answer.red ?? { result: 'green' }
}

passSteps.register({ name: 'visual', rank: 40, run: visualStep })
