import { appendFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import type { Harness } from '@werk/harness-port'
import { askPrompt, createWatch, denyComment, loopPrompt, parseAskVerdict, parseLoopVerdict, type Watch, type WatchAction } from '@werk/build'
import type { Runner, RunnerProcess } from '@werk/runner-port'

export interface AgentResult {
  ok: boolean
  costUsd: number
  error?: string
  /** A stop of the loop or an archive ended the session. */
  aborted: boolean
  /** The text blocks that the agent wrote in its turn, in order. */
  text: string
  /** The overseer ended the session, and why (#build-overseer). */
  ended?: { why: 'silent' | 'frozen' | 'cap' | 'looping'; detail: string }
  /** The samples of the process probe in this session, and the ones that could not read the process table (#build-overseer-inflight). */
  samples?: number
  failedSamples?: number
}

/** What the overseer needs to watch a session: its limits and a classification call (#build-overseer). */
export interface OverseerInput {
  /** The ticket's words, which the classifications judge a call and a loop against. */
  brief: string
  silenceMs: number
  capMs: number
  loopEveryMs?: number
  /** How often the overseer reads the clock and probes the calls in flight. */
  tickMs?: number
  /** A short model call: the answer text, or undefined when no answer came in time. */
  classify(prompt: string): Promise<string | undefined>
}

export interface AgentInput {
  /** The role of the session. Omitted means a builder. */
  role?: string
  /** A fixed tool list. A call outside it is refused by the agent's runtime with no ask (#pipe-judge-read-only). */
  allowedTools?: string[]
  /** The agent's own permission mode. Omitted means auto. */
  permissionMode?: string
  harness: Harness
  runner: Runner
  cwd: string
  prompt: string
  /** The whole environment of the session. The caller composes it: a project's settings all together or none (#pipe-agent-board-env). */
  env: Record<string, string>
  /** The session tag: every event that the agent's calls append records it (#agents-cli-args). */
  tag: string
  /** The file that holds the agent's stream, one line per event with its time. */
  log: string
  signal: AbortSignal
  /** A pipeline session has an overseer. A session without one refuses every ask. */
  overseer?: OverseerInput
}

const NO_ASK = 'no person is here to answer: a builder asks nothing, and a call that needs an answer is refused'

/**
 * Starts one fresh agent, with the role builder unless the input names another, writes its stream to the session log, and returns when its first turn ends. The session is
 * stopped then, so no agent lives longer than one pass (#build-stateless). A call that the agent's engine cannot settle is refused.
 */
export async function runAgent(input: AgentInput): Promise<AgentResult> {
  mkdirSync(dirname(input.log), { recursive: true })
  const write = (entry: unknown) => appendFileSync(input.log, `${JSON.stringify({ at: new Date().toISOString(), ...(entry as object) })}\n`)
  const env = { ...input.env, WERK_SESSION: input.tag }

  // The runner is wrapped to keep the process of the session, which the overseer probes and whose children it ends.
  let proc: RunnerProcess | undefined
  const runner: Runner = {
    start: async (spec) => {
      proc = await input.runner.start(spec)
      return proc
    },
  }
  let session: Awaited<ReturnType<Harness['start']>>
  try {
    session = await input.harness.start(
      {
        role: input.role ?? 'builder',
        cwd: input.cwd,
        prompt: input.prompt,
        env,
        permissionMode: input.permissionMode ?? 'auto',
        ...(input.allowedTools === undefined ? {} : { allowedTools: input.allowedTools }),
      },
      runner,
    )
  } catch (error) {
    write({ type: 'start-failed', error: (error as Error).message })
    return { ok: false, costUsd: 0, error: `the agent did not start: ${(error as Error).message}`, aborted: false, text: '' }
  }
  const stop = () => void session.stop()
  if (input.signal.aborted) stop()
  input.signal.addEventListener('abort', stop, { once: true })

  const overseer = input.overseer
  const now = () => Date.now()
  const watch =
    overseer &&
    createWatch(
      { silenceMs: overseer.silenceMs, capMs: overseer.capMs, ...(overseer.loopEveryMs === undefined ? {} : { loopEveryMs: overseer.loopEveryMs }) },
      now(),
    )
  let ended: (WatchAction & { kind: 'cancel-session' }) | undefined
  const act = (entry: Record<string, unknown>) => write({ type: 'overseer', ...entry })
  const cancelSession = (action: WatchAction & { kind: 'cancel-session' }) => {
    if (ended) return
    ended = action
    act({ act: 'cancel-session', why: action.why, detail: action.detail })
    stop()
  }

  /** An ask goes to a classification call. No verdict means deny (#build-overseer-asks). */
  const answerAsk = async (event: { id: string; tool: string; input: unknown }) => {
    // A judge has a fixed tool list and cannot ask for more (#pipe-judge-read-only), so its ask is refused without a call.
    if (!overseer || input.permissionMode === 'dontAsk') return session.answer(event.id, false, { message: NO_ASK })
    const prompt = askPrompt({ tool: event.tool, input: event.input, ticket: overseer.brief })
    // An input over the limit is denied without a call: the classifier must see all of what the builder would run.
    const verdict =
      prompt === undefined
        ? { allow: false, comment: 'the tool input is too long to judge in full' }
        : parseAskVerdict(await overseer.classify(prompt).catch(() => undefined))
    act({ act: 'ask', id: event.id, tool: event.tool, allow: verdict?.allow === true, comment: verdict?.comment ?? denyComment(undefined) })
    if (verdict?.allow) session.answer(event.id, true)
    else session.answer(event.id, false, { message: denyComment(verdict) })
    watch?.event({ type: 'overseer' }, now())
  }

  const classifyLoop = async (w: Watch, calls: Extract<WatchAction, { kind: 'classify' }>['calls']) => {
    if (!overseer) return
    const answer = parseLoopVerdict(await overseer.classify(loopPrompt({ brief: overseer.brief, calls })).catch(() => undefined))
    act({ act: 'loop-verdict', looping: answer?.looping ?? null, reason: answer?.reason ?? 'no verdict' })
    const action = w.verdict(answer)
    if (action?.kind === 'cancel-session') cancelSession(action)
  }

  let ticking = false
  let finished = false
  const tick = async () => {
    if (!watch || ticking || ended) return
    ticking = true
    try {
      for (const id of watch.probes()) {
        const probe = (await proc?.probe?.()) ?? { ok: false as const, error: 'the runner cannot read a process tree' }
        if (finished) return
        if (probe.ok) watch.sample(id, { status: 'ok', cpuMs: probe.cpuMs, processes: probe.processes }, now())
        else {
          // A sample for a call that already ended is dropped, so the log holds exactly the failures that the pass counts.
          if (watch.sample(id, { status: 'unknown', error: probe.error }, now())) act({ act: 'probe-failed', id, error: probe.error })
        }
      }
      for (const action of watch.tick(now())) {
        if (action.kind === 'cancel-session') cancelSession(action)
        else if (action.kind === 'classify') void classifyLoop(watch, action.calls)
        else {
          act({ act: 'cancel-call', id: action.id, name: action.name, evidence: action.evidence })
          await proc?.stopChildren?.()
          session.send(`werk cancelled your ${action.name} call: ${action.evidence}. Continue without it.`)
        }
      }
    } finally {
      ticking = false
    }
  }
  const timer = overseer ? setInterval(() => void tick(), overseer.tickMs ?? 5000) : undefined

  let result: AgentResult = { ok: false, costUsd: 0, error: 'the agent ended without a result', aborted: false, text: '' }
  const texts: string[] = []
  try {
    for await (const event of session.events()) {
      // A streamed piece of text keeps the silence clock armed and is not logged (#build-overseer-silence).
      if (!watch || watch.event(event, now()).log) write(event)
      if (event.type === 'text') texts.push(event.text)
      if (event.type === 'ask') {
        void answerAsk(event).catch(() => {})
      } else if (event.type === 'end') {
        result = { ok: event.ok, costUsd: event.costUsd ?? 0, aborted: false, text: '', ...(event.error === undefined ? {} : { error: event.error }) }
        break
      }
    }
  } finally {
    finished = true
    if (timer) clearInterval(timer)
    input.signal.removeEventListener('abort', stop)
    await session.stop()
  }
  const done = { ...result, text: texts.join('\n'), ...(watch ? { samples: watch.stats().samples, failedSamples: watch.stats().failed } : {}) }
  if (input.signal.aborted) return { ...done, ok: false, aborted: true }
  const overseen = ended as (WatchAction & { kind: 'cancel-session' }) | undefined
  if (overseen)
    return {
      ...done,
      ok: false,
      ended: { why: overseen.why, detail: overseen.detail },
      error: `the overseer ended the session (${overseen.why}): ${overseen.detail}`,
    }
  return done
}
