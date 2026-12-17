import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { agentProjectEnv, parseReviewReport, RUN_REVIEW_ROLE, reviewTag, runReviewPrompt } from '@werk/build'
import type { ReviewReportEntry } from '@werk/wire'
import { agentEnv, launcherScript, runsFromSource } from '../launcher.ts'
import { mapPaths } from '../mapfolder.ts'
import { runAgent } from './agent.ts'
import type { WorkerContext } from './context.ts'
import { projectSettings } from './scratch.ts'

/** How often the review waits between two looks at the log for an accept that carries its session tag. */
const WATCH_MS = 250

/**
 * The run review (#build-run-review): the decisions of the run become proposed cards that are already decided, and then one agent with the role run-review reads every card the run
 * proposed, searches the map for duplicates and contradictions, and reworks them. It works on the real map, so it gets a launcher of the real project. It accepts nothing: the program ends
 * it when the log shows an accept that carries its session tag, and its report is dropped. Returns the report of the review, or undefined when no card was proposed, the session
 * broke or an accept ended it.
 */
export async function reviewRun(ctx: WorkerContext): Promise<ReviewReportEntry[] | undefined> {
  const { client } = ctx
  const { cards } = await client.proposeDecisions()
  if (cards.length === 0) return undefined

  const tag = reviewTag(ctx.run)
  const step = tag
  await client.stepStart(step, 'run-review', `review of the cards run ${ctx.run} proposed`)
  const started = Date.now()
  const bin = mkdtempSync(join(tmpdir(), 'werk-review-'))
  const stop = new AbortController()
  const onStop = () => stop.abort()
  if (ctx.signal.aborted) onStop()
  ctx.signal.addEventListener('abort', onStop, { once: true })
  let accepted = false
  const watcher = setInterval(() => {
    client
      .reviewAccepted()
      .then((answer) => {
        if (answer && !accepted) {
          accepted = true
          stop.abort()
        }
      })
      .catch(() => {})
  }, WATCH_MS)
  try {
    mkdirSync(bin, { recursive: true })
    const file = join(bin, 'werk')
    const entry = runsFromSource(process.execPath) ? join(import.meta.dir, '..', 'cli.ts') : undefined
    writeFileSync(file, launcherScript(process.execPath, entry))
    chmodSync(file, 0o755)
    const agent = await runAgent({
      role: RUN_REVIEW_ROLE,
      harness: ctx.harness,
      runner: ctx.runner,
      cwd: ctx.root,
      env: agentProjectEnv({ base: agentEnv(process.env, bin), project: projectSettings(ctx.root), inProject: true }),
      prompt: runReviewPrompt({ run: ctx.run, subtree: ctx.subtree, cards }),
      tag,
      log: join(mapPaths(ctx.root).folder, 'transcripts', `${tag}.jsonl`),
      signal: stop.signal,
    })
    await client.stepEnd(step, {
      wallMs: Date.now() - started,
      result: agent.ok || accepted ? 'green' : 'red',
      ...(agent.ok || accepted ? {} : { gate: 'run-review', cause: 'infra' }),
      cost: { usd: agent.costUsd, tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } },
    })
    if (accepted || !agent.ok) return undefined
    return parseReviewReport(agent.text)
  } finally {
    clearInterval(watcher)
    ctx.signal.removeEventListener('abort', onStop)
    rmSync(bin, { recursive: true, force: true })
  }
}
