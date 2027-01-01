/**
 * The I/O half of the run's decision review. See #build-run-review.
 *
 * The run starts the review when it ends, before G2 opens and before the digest is written. The
 * review is one agent session through the one agent runner, like every other role
 * (#pipe-agent-runner), and it starts subagents as it chooses. It writes proposals through the
 * command line against the project's map, records on the board what became of each decision,
 * and accepts nothing. Three guards hold that, and the first two stop an accept before it is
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
import { appendBoard, foldBoard, readBoard } from './board.ts'
import type { Ticket } from './board.ts'
import {
  acceptedByReview,
  attemptsAccept,
  decisionsFile,
  joinResults,
  openDecisions,
  originOf,
  parseReview,
  proposedSince,
  renderProposal,
  REVIEW_SILENCE_MS,
  REVIEW_TOOLS,
  reviewPrompt,
  reviewScope,
  reviewSession,
  unknownCards,
} from './card-review.ts'
import type { ReviewOutcome, ReviewResult } from './card-review.ts'
import { decisionRef } from './decisions.ts'
import { fold } from './fold.ts'
import { readEvents } from './log.ts'
import { appendPipeline } from './pipeline.ts'
import { runHeadless } from './prototype.ts'
import { paths } from './project.ts'
import { AGENTS_DIR, INSTRUCTIONS_PATH } from './instructions.ts'

/** The role text of the review: prompt words only, in a Markdown file (#prin-logic). */
export const REVIEWER_PROMPT = join(AGENTS_DIR, 'decision-reviewer.md')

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

/** The result that the run's review left, for a digest that is written again with no review. */
export function savedReview(cwd: string, run: string, boardPath: string): ReviewOutcome | undefined {
  const saved = readSaved(savedFile(cwd, run), foldBoard(readBoard(boardPath)).plans.get(run)?.startedAt)
  return saved && { ran: true, result: saved.result }
}

/** A card that the review removed, or recorded and never proposed, holds no decision: the
 *  decision waits again. A card a person discarded stays on record, since that is a ruling. */
function reopenLost(o: { run: string; boardPath: string; logPath: string; fromSeq: number; session: string; waiting: Set<string> }): void {
  const events = readEvents(o.logPath)
  const g = fold(events)
  const dropped = new Set(events.filter((e) => e.type === 'change.discarded' && e.session === o.session).map((e) => String(e.payload?.id)))
  for (const t of foldBoard(readBoard(o.boardPath)).tickets.values()) {
    if (t.run !== o.run) continue
    for (const d of t.decisions) {
      if (!d.card || g.nodes.has(d.card)) continue
      if (dropped.has(d.card) || o.waiting.has(decisionRef(d)))
        appendBoard('ticket.decision.open', { id: t.id, decision: d.decision }, { path: o.boardPath })
    }
  }
}

/**
 * Review the decisions of the run that have no card and no reason, and the cards that the run's
 * planner and builders proposed and a person has not accepted. Returns undefined when there is
 * nothing to read, so such a run runs no agent. A session that fails keeps what it recorded, and
 * the next end of the run reviews the rest. `costUsd` is the session's cost, also when it failed.
 */
export async function reviewRun(
  cwd: string,
  o: {
    run: string
    tickets: Ticket[]
    logPath?: string
    boardPath?: string
    pipelinePath?: string
    /** The folder of the built code, `cwd` when left out. */
    code?: string
    timeoutMs: number
    silenceMs?: number
    signal?: AbortSignal
  },
): Promise<{ outcome: ReviewOutcome; costUsd: number } | undefined> {
  const logPath = o.logPath ?? paths.log
  const boardPath = o.boardPath ?? paths.board
  const pipelinePath = o.pipelinePath ?? paths.pipeline
  const code = resolve(cwd, o.code ?? '.')
  const file = savedFile(cwd, o.run)
  const plan = foldBoard(readBoard(boardPath)).plans.get(o.run)?.startedAt
  const saved = readSaved(file, plan)
  const before = readEvents(logPath)
  const g = fold(before)
  const open = openDecisions(o.tickets)
  const scope = reviewScope(g, { run: o.run, tickets: o.tickets, events: before }).filter((id) => !saved?.reviewed.includes(id))
  if (!scope.length && !open.length) return saved ? { outcome: { ran: true, result: saved.result }, costUsd: 0 } : undefined

  const failed = (why: string, costUsd: number) => ({ outcome: { ran: false as const, why }, costUsd })
  const dir = join(cwd, '.werk', 'runs', `${safe(o.run)}-review`)
  let prompt: string
  try {
    const proposals = scope.map((id) => renderProposal(g, id, originOf(o.tickets, id)))
    const { text, parts } = decisionsFile(g, o.tickets, proposals)
    prompt = reviewPrompt(readFileSync(REVIEWER_PROMPT, 'utf8'), {
      run: o.run,
      open: open.length,
      proposals: scope.length,
      parts,
      minutes: Math.max(1, Math.round(o.timeoutMs / 60_000)),
      until: new Date(Date.now() + o.timeoutMs).toTimeString().slice(0, 5),
      dir: resolve(dir),
      code,
    })
    // A subagent gets neither the prompt nor the appended instructions, so both are files.
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'decisions.md'), `${text}\n`)
    writeFileSync(join(dir, 'brief.md'), prompt)
    writeFileSync(join(dir, 'rules.md'), readFileSync(INSTRUCTIONS_PATH, 'utf8'))
  } catch (e) {
    return failed(`its prompt could not be written: ${e instanceof Error ? e.message : String(e)}`, 0)
  }
  const fromSeq = before.at(-1)?.seq ?? 0
  // Every command of this session records the tag, so the log tells its accepts from a person's.
  const session = reviewSession(o.run, randomUUID().slice(0, 8))
  const transcript = join(dir, 'card-reviewer.jsonl')

  // The first command that runs the accept verb ends the session.
  const stop = new AbortController()
  let attempt: string | undefined
  let tools: unknown
  const signal = o.signal ? AbortSignal.any([o.signal, stop.signal]) : stop.signal
  const ref = { build: `${safe(o.run)}-review`, ticket: o.run, step: 'session' as const, name: 'card-reviewer' }
  const since = Date.now()
  appendPipeline('step.started', ref, { path: pipelinePath })
  const out = await runHeadless(cwd, prompt, {
    timeoutMs: o.timeoutMs,
    silenceMs: o.silenceMs ?? REVIEW_SILENCE_MS,
    signal,
    tools: REVIEW_TOOLS,
    onlyTools: true,
    role: 'card-reviewer',
    logPath: transcript,
    ...(code !== resolve(cwd) ? { extraArgs: ['--add-dir', code] } : {}),
    // With background tasks off, a subagent's result comes back in the turn that started it, so
    // the session cannot answer while one still runs.
    env: { WERK_LOG: logPath, WERK_BOARD: resolve(boardPath), WERK_SESSION: session, CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '1' },
    instructions: true,
    onEvent: (e) => {
      if (e?.type === 'system' && e.subtype === 'init') tools = e.tools
      // A subagent's calls are on the same stream, so this watches them too.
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

  reopenLost({ run: o.run, boardPath, logPath, fromSeq, session, waiting: new Set(open.map(decisionRef)) })
  // Claude Code names the Agent tool "Task" in this list.
  const alone = Array.isArray(tools) && !tools.includes('Agent') && !tools.includes('Task')
  if (alone) console.error('  decision review: the session had no Agent tool, so it worked without subagents')

  const after = readEvents(logPath)
  const accepted = acceptedByReview(after, session)
  const partial = 'What it proposed already waits in the map: read the proposed cards there.'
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
  const result: ReviewResult = { ...parsed, ...(unknown.length ? { unknown } : {}), ...(alone ? { alone } : {}) }
  const joined = saved ? joinResults(saved.result, result) : result
  const reviewed = [...new Set([...(saved?.reviewed ?? []), ...scope, ...proposedSince(after, fromSeq)])]
  writeFileSync(file, JSON.stringify({ reviewed, result: joined, ...(plan ? { plan } : {}) } satisfies Saved, null, 2) + '\n')
  return { outcome: { ran: true, result: joined }, costUsd }
}
