import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { agentProjectEnv, type HeldStep, type PortRange, parseSteps, stepAuthorPrompt } from '@werk/build'
import type { Harness } from '@werk/harness-port'
import type { Runner } from '@werk/runner-port'
import type { RunBrief } from '@werk/wire'
import { runAgent } from './agent.ts'
import type { Client } from './client.ts'
import { readSteps, writeSteps } from './held-store.ts'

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
    if (steps.length > 0) writeSteps(input.root, input.word, input.ticket, steps)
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
