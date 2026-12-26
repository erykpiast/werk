/**
 * The I/O half of the run's card review. See #build-run-review.
 *
 * The run starts the review when it ends, before G2 opens and before the digest is written. The
 * review is one agent session through the one agent runner, like every other role
 * (#pipe-agent-runner). It writes proposals through the command line against the project's map,
 * and it accepts nothing. Three guards hold that, and the first two stop an accept before it is
 * logged: the tool list holds no accept, the session's stream is watched for the accept verb
 * and the session ends at the first one, and the log is read after the session for an accept
 * that carries the review's session tag. A person's accept in the same window has no tag and
 * does not count. A review that fails any guard, fails to answer, or runs
 * out of time is not a failure of the run: the outcome says why, and G2 opens on a digest that
 * says the review did not run.
 */
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { foldBoard, readBoard } from './board.ts'
import type { Ticket } from './board.ts'
import {
  acceptedByReview,
  attemptsAccept,
  joinResults,
  parseReview,
  proposedSince,
  REVIEW_TOOLS,
  reviewPrompt,
  reviewScope,
  reviewSession,
  unknownCards,
} from './card-review.ts'
import type { ReviewOutcome, ReviewResult } from './card-review.ts'
import { fold } from './fold.ts'
import { readEvents } from './log.ts'
import { appendPipeline } from './pipeline.ts'
import { runHeadless } from './prototype.ts'
import { paths } from './project.ts'
import { AGENTS_DIR } from './instructions.ts'

/** The role text of the review: prompt words only, in a Markdown file (#prin-logic). */
export const REVIEWER_PROMPT = join(AGENTS_DIR, 'card-reviewer.md')

/** What a finished review leaves beside the run, so a second end of the same run reads its
 *  result instead of reading the same cards again. `reviewed` holds every card it has read.
 *  `plan` is when the subtree's plan started: a later plan of the same subtree is another run,
 *  whose cards the earlier result does not describe. */
type Saved = { reviewed: string[]; result: ReviewResult; plan?: string }

const safe = (run: string) => run.replace(/[^A-Za-z0-9_.-]+/g, '-')
const savedFile = (cwd: string, run: string) => join(cwd, '.werk', 'runs', `${safe(run)}-review.json`)

function readSaved(path: string, plan: string | undefined): Saved | undefined {
  if (!existsSync(path)) return undefined
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8')) as Saved
    if (raw.plan !== plan) return undefined
    return Array.isArray(raw.reviewed) && Array.isArray(raw.result?.groups) ? raw : undefined
  } catch {
    return undefined
  }
}

/**
 * Review the cards that the run's planner and builders proposed and a person has not accepted.
 * Returns undefined when there is nothing to read, so a run with no proposal runs no agent.
 * `costUsd` is the session's cost, also when it failed.
 */
export async function reviewRun(
  cwd: string,
  o: {
    run: string
    tickets: Ticket[]
    logPath?: string
    boardPath?: string
    pipelinePath?: string
    timeoutMs: number
    silenceMs?: number
    signal?: AbortSignal
  },
): Promise<{ outcome: ReviewOutcome; costUsd: number } | undefined> {
  const logPath = o.logPath ?? paths.log
  const boardPath = o.boardPath ?? paths.board
  const pipelinePath = o.pipelinePath ?? paths.pipeline
  const file = savedFile(cwd, o.run)
  const plan = foldBoard(readBoard(boardPath)).plans.get(o.run)?.startedAt
  const saved = readSaved(file, plan)
  const before = readEvents(logPath)
  const g = fold(before)
  const scope = reviewScope(g, { run: o.run, tickets: o.tickets }).filter((id) => !saved?.reviewed.includes(id))
  if (!scope.length) return saved ? { outcome: { ran: true, result: saved.result }, costUsd: 0 } : undefined

  const failed = (why: string, costUsd: number) => ({ outcome: { ran: false as const, why }, costUsd })
  let prompt: string
  try {
    prompt = reviewPrompt(readFileSync(REVIEWER_PROMPT, 'utf8'), g, { run: o.run, tickets: o.tickets, scope })
  } catch (e) {
    return failed(`its prompt could not be read: ${e instanceof Error ? e.message : String(e)}`, 0)
  }
  const fromSeq = before.at(-1)?.seq ?? 0
  // Every command of this session records the tag, so the log tells its accepts from a person's.
  const session = reviewSession(o.run, randomUUID().slice(0, 8))
  const dir = join(cwd, '.werk', 'runs', `${safe(o.run)}-review`)
  mkdirSync(dir, { recursive: true })
  const transcript = join(dir, 'card-reviewer.jsonl')

  // The first command that runs the accept verb ends the session.
  const stop = new AbortController()
  let attempt: string | undefined
  const signal = o.signal ? AbortSignal.any([o.signal, stop.signal]) : stop.signal
  const ref = { build: `${safe(o.run)}-review`, ticket: o.run, step: 'session' as const, name: 'card-reviewer' }
  const since = Date.now()
  appendPipeline('step.started', ref, { path: pipelinePath })
  const out = await runHeadless(cwd, prompt, {
    timeoutMs: o.timeoutMs,
    silenceMs: o.silenceMs,
    signal,
    tools: REVIEW_TOOLS,
    onlyTools: true,
    role: 'card-reviewer',
    logPath: transcript,
    env: { WERK_LOG: logPath, WERK_BOARD: resolve(boardPath), WERK_SESSION: session },
    instructions: true,
    onEvent: (e) => {
      if (e?.type !== 'assistant' || !Array.isArray(e.message?.content)) return
      for (const c of e.message.content) {
        const command = c?.type === 'tool_use' && c.name === 'Bash' ? String(c.input?.command ?? '') : ''
        if (command && attemptsAccept(command)) {
          attempt ??= command
          stop.abort()
        }
      }
    },
  })
  const costUsd = out.costUsd ?? 0
  appendPipeline(
    'step.ended',
    {
      ...ref,
      ms: Date.now() - since,
      result: out.stopped ? 'stopped' : out.silent ? 'silent' : out.error ? 'error' : 'ok',
      ...(out.costUsd !== undefined ? { costUsd: out.costUsd } : {}),
      ...(out.tokens ? { tokens: out.tokens } : {}),
      ...(out.turns !== undefined ? { turns: out.turns } : {}),
      ...(out.error ? { error: out.error } : {}),
      file: relative(cwd, transcript),
    },
    { path: pipelinePath },
  )

  const after = readEvents(logPath)
  const accepted = acceptedByReview(after, session)
  const partial = 'Some cards may be reworked already: read the proposed cards in the map.'
  if (attempt) return failed(`the review ran the accept verb (${attempt.slice(0, 80)}), and only a person accepts. ${partial}`, costUsd)
  if (accepted.length)
    return failed(
      `the log shows an accept of ${accepted.map((c) => `#${c}`).join(', ')} during the review, and the review has no accept path, so its result is dropped. ${partial}`,
      costUsd,
    )
  if (out.error) return failed(`its session ended: ${out.error}. ${partial}`, costUsd)
  const parsed = parseReview(out.result ?? '')
  if (typeof parsed === 'string') return failed(`${parsed}. ${partial}`, costUsd)

  const g1 = fold(after)
  const unknown = unknownCards(parsed, (id) => g1.nodes.has(id))
  const result: ReviewResult = { ...parsed, ...(unknown.length ? { unknown } : {}) }
  const joined = saved ? joinResults(saved.result, result) : result
  const reviewed = [...new Set([...(saved?.reviewed ?? []), ...scope, ...proposedSince(after, fromSeq)])]
  writeFileSync(file, JSON.stringify({ reviewed, result: joined, ...(plan ? { plan } : {}) } satisfies Saved, null, 2) + '\n')
  return { outcome: { ran: true, result: joined }, costUsd }
}
