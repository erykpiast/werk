import { BINDER_SILENCE_MS, clampCaps, SILENCE_MS } from '@werk/build'
import type { Harness } from '@werk/harness-port'
import type { Runner } from '@werk/runner-port'
import { type AgentInput, type OverseerInput, runAgent } from './agent.ts'

/** A classification call that does not answer in this time gives no verdict. It is shorter than the silence limit, so an ask never makes a session silent. */
const CLASSIFY_TIMEOUT_MS = 30_000

/** The wall-clock cap of a session in seconds, read through the one clamp that every command that runs agents shares (#build-overseer-loop). */
export function sessionCapMs(env: Record<string, string | undefined>): number {
  return clampCaps({ capSeconds: env.WERK_SESSION_CAP_SECONDS, agents: env.WERK_AGENTS }).capSeconds * 1000
}

/** The silence limit of a role: the held-out binder runs long commands that print nothing, so it gets longer (#build-overseer-silence). */
export const silenceFor = (role: string): number => (role === 'binder' ? BINDER_SILENCE_MS : SILENCE_MS)

export interface OverseerSetup {
  harness: Harness
  runner: Runner
  cwd: string
  env: Record<string, string>
  /** The ticket's words. */
  brief: string
  /** The path that the log of the classification calls starts with. */
  logBase: string
  role?: string
  /** The caps are read from this environment. */
  settings?: Record<string, string | undefined>
}

/**
 * The overseer of a pipeline session: its limits, and a classification call that is a short session of its own with no tools. A call that fails or runs out of time
 * gives no answer (#build-overseer).
 */
export function overseerFor(setup: OverseerSetup): OverseerInput {
  const classify = async (prompt: string): Promise<string | undefined> => {
    const input: AgentInput = {
      role: 'overseer',
      allowedTools: [],
      permissionMode: 'dontAsk',
      harness: setup.harness,
      runner: setup.runner,
      cwd: setup.cwd,
      env: setup.env,
      prompt,
      tag: `${setup.logBase.split('/').at(-1)}.overseer`,
      log: `${setup.logBase}.overseer.jsonl`,
      signal: AbortSignal.timeout(CLASSIFY_TIMEOUT_MS),
    }
    const answer = await runAgent(input)
    return answer.ok ? answer.text : undefined
  }
  return { brief: setup.brief, silenceMs: silenceFor(setup.role ?? 'builder'), capMs: sessionCapMs(setup.settings ?? process.env), classify }
}
