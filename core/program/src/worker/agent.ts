import { appendFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import type { Harness } from '@werk/harness-port'
import type { Runner } from '@werk/runner-port'

export interface AgentResult {
  ok: boolean
  costUsd: number
  error?: string
  /** A stop of the loop or an archive ended the session. */
  aborted: boolean
  /** The text blocks that the agent wrote in its turn, in order. */
  text: string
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
      input.runner,
    )
  } catch (error) {
    write({ type: 'start-failed', error: (error as Error).message })
    return { ok: false, costUsd: 0, error: `the agent did not start: ${(error as Error).message}`, aborted: false, text: '' }
  }
  const stop = () => void session.stop()
  if (input.signal.aborted) stop()
  input.signal.addEventListener('abort', stop, { once: true })

  let result: AgentResult = { ok: false, costUsd: 0, error: 'the agent ended without a result', aborted: false, text: '' }
  const texts: string[] = []
  try {
    for await (const event of session.events()) {
      write(event)
      if (event.type === 'text') texts.push(event.text)
      if (event.type === 'ask') {
        session.answer(event.id, false, { message: NO_ASK })
      } else if (event.type === 'end') {
        result = { ok: event.ok, costUsd: event.costUsd ?? 0, aborted: false, text: '', ...(event.error === undefined ? {} : { error: event.error }) }
        break
      }
    }
  } finally {
    input.signal.removeEventListener('abort', stop)
    await session.stop()
  }
  const done = { ...result, text: texts.join('\n') }
  return input.signal.aborted ? { ...done, ok: false, aborted: true } : done
}
