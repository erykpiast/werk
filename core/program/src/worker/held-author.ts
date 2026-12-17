import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  agentProjectEnv,
  applyRefresh,
  type HeldStep,
  type PortRange,
  parseRefresh,
  parseSteps,
  type Refreshed,
  refreshPrompt,
  type StepVersions,
  staleSteps,
  stepAuthorPrompt,
  versionsFor,
} from '@werk/build'
import type { Harness } from '@werk/harness-port'
import type { Runner } from '@werk/runner-port'
import type { RunBrief } from '@werk/wire'
import { runAgent } from './agent.ts'
import { type Client, CoreGone } from './client.ts'
import { forgetSteps, readSteps, readStepsFile, writeSteps } from './held-store.ts'

const NO_TOKENS = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }

export interface AuthorInput {
  client: Client
  harness: Harness
  runner: Runner
  /** The map's folder, which holds the steps outside every worktree. */
  root: string
  word: string
  ticket: string
  brief: RunBrief
  /** The step of the build, which the author's step belongs to. */
  buildStep: string
  range: PortRange
  /** The path that the author's session log starts with. */
  logBase: string
  signal: AbortSignal
}

/**
 * Starts the step author for a build (#val-heldout-steps): a fresh agent with the role step-author and no tools, in an empty folder, which writes the ticket's steps from
 * the brief and the cited cards. The steps are stored in the map's folder, outside the worktree (#val-heldout). A ticket whose steps are stored already keeps them.
 * The promise never rejects: an author that fails leaves no steps, and the held-out step is then not run.
 */
export function startAuthor(input: AuthorInput): Promise<HeldStep[]> {
  return author(input).catch(() => [])
}

async function author(input: AuthorInput): Promise<HeldStep[]> {
  const stored = readSteps(input.root, input.word)
  if (stored !== undefined) return stored
  const { client, brief } = input
  const step = `${input.buildStep}.steps`
  await client.stepStart(step, 'step-author', `step author for ${input.ticket}`, input.buildStep)
  const started = Date.now()
  const empty = mkdtempSync(join(tmpdir(), 'werk-author-'))
  try {
    const agent = await runAgent({
      role: 'step-author',
      allowedTools: [],
      permissionMode: 'dontAsk',
      harness: input.harness,
      runner: input.runner,
      cwd: empty,
      env: agentProjectEnv({ base: process.env, project: {}, inProject: false, range: input.range }),
      prompt: stepAuthorPrompt({
        whatToBuild: brief.whatToBuild,
        criteria: brief.criteria,
        cards: brief.cards.map((card) => ({ id: card.id, title: card.title, why: card.why, body: card.body })),
      }),
      tag: input.logBase.split('/').at(-1) as string,
      log: `${input.logBase}.author.jsonl`,
      signal: input.signal,
    })
    const steps = agent.ok ? parseSteps(agent.text) : []
    // Each step records the version of each card it was written from, so a later change to a card is seen before the step runs (#val-heldout-fresh).
    const versions: StepVersions = Object.fromEntries(steps.map((step) => [step.id, versionsFor(step, brief.versions)]))
    if (steps.length > 0) writeSteps(input.root, input.word, input.ticket, steps, versions)
    const ok = agent.ok && steps.length > 0
    await client.stepEnd(step, {
      wallMs: Date.now() - started,
      result: ok ? 'green' : 'red',
      ...(ok ? {} : { gate: 'held-out', cause: 'infra' }),
      cost: { usd: agent.costUsd, tokens: NO_TOKENS },
    })
    return steps
  } finally {
    rmSync(empty, { recursive: true, force: true })
  }
}

export interface FreshInput {
  client: Client
  harness: Harness
  runner: Runner
  root: string
  word: string
  ticket: string
  /** The pipeline step that the rewrite belongs to. */
  parent: string
  range: PortRange
  logBase: string
  signal: AbortSignal
}

/**
 * Sends every step whose source card changed back to the step author, before steps run, in a ticket's build and in the final run (#val-heldout-fresh). The author rewrites a step from the
 * current card or drops it; a step it could not rewrite stays in the file and is not run. The file keeps the rewritten steps with the versions they now rest on.
 * The promise rejects only when the core cannot be reached: a failed author leaves every stale step not run.
 */
export async function freshSteps(input: FreshInput): Promise<Refreshed> {
  const file = readStepsFile(input.root, input.word)
  if (file === undefined) return { steps: [], unrewritten: new Map(), versions: {} }
  const { client } = input
  const brief = await client.brief(input.ticket)
  const stale = staleSteps(file.steps, file.versions, brief.versions)
  if (stale.length === 0) return { steps: file.steps, unrewritten: new Map(), versions: file.versions }

  const step = `${input.parent}.steps-again`
  await client.stepStart(
    step,
    'step-author',
    `step author rewrites ${stale.length} ${stale.length === 1 ? 'step' : 'steps'} of ${input.ticket}`,
    input.parent,
  )
  const started = Date.now()
  const empty = mkdtempSync(join(tmpdir(), 'werk-author-'))
  let answer = new Map<string, HeldStep | 'drop'>()
  let ok = false
  let cost = 0
  try {
    const agent = await runAgent({
      role: 'step-author',
      allowedTools: [],
      permissionMode: 'dontAsk',
      harness: input.harness,
      runner: input.runner,
      cwd: empty,
      env: agentProjectEnv({ base: process.env, project: {}, inProject: false, range: input.range }),
      prompt: refreshPrompt({
        whatToBuild: brief.whatToBuild,
        criteria: brief.criteria,
        cards: brief.cards.map((card) => ({ id: card.id, title: card.title, why: card.why, body: card.body })),
        steps: stale,
      }),
      tag: input.logBase.split('/').at(-1) as string,
      log: `${input.logBase}.author-again.jsonl`,
      signal: input.signal,
    })
    cost = agent.costUsd
    ok = agent.ok
    if (agent.ok) answer = parseRefresh(agent.text)
  } catch (error) {
    if (error instanceof CoreGone) throw error
  } finally {
    rmSync(empty, { recursive: true, force: true })
  }
  const refreshed = applyRefresh(file.steps, stale, answer, file.versions, brief.versions)
  writeSteps(input.root, input.word, input.ticket, refreshed.steps, refreshed.versions)
  // A rewritten or dropped step has a new text, so its kept test is stale: the binder binds the new text from nothing.
  forgetSteps(
    input.root,
    input.word,
    stale.map((step) => step.id).filter((id) => answer.has(id)),
  )
  await client.stepEnd(step, {
    wallMs: Date.now() - started,
    result: ok ? 'green' : 'red',
    ...(ok ? {} : { gate: 'held-out', cause: 'infra' }),
    cost: { usd: cost, tokens: NO_TOKENS },
  })
  return refreshed
}
