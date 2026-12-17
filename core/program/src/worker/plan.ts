import { WireError, call } from '../wire-client.ts'
import type { Client } from './client.ts'

/** What a Build press does before the merge loop: it writes the plan's start, reaches its one step, and places the subtree's ticket folder (#ui-build-button). */
export type PlacePhase = { ok: true; lines: string[] } | { ok: false; reason: string }

export async function placePhase(options: {
  baseUrl: string
  client: Client
  plan: string
  subtree: string
  log(line: string): void
}): Promise<PlacePhase> {
  const { baseUrl, client, plan, subtree } = options
  const stamp = await client.stamp()
  await client.record({
    type: 'board:plan-started',
    plan,
    subtree,
    pid: process.pid,
    commit: stamp.commit,
    ...(stamp.changes ? { changes: stamp.changes } : {}),
  })
  options.log(`plan ${plan} over #${subtree} started in process ${process.pid}`)
  await client.record({ type: 'board:plan-step', plan, step: 'placing' })
  try {
    const placed = await call(baseUrl, 'board.place', { subtree, plan, actor: 'agent' })
    // A place whose own checks drop every ticket ends the plan as failed, with the check output (#ui-build-button).
    if (placed.placed.length === 0) return { ok: false, reason: placed.lines.join('\n') || `no ticket of #${subtree} was placed` }
    return { ok: true, lines: placed.lines }
  } catch (error) {
    if (error instanceof WireError && error.code !== 'unreachable') return { ok: false, reason: error.message }
    throw error
  }
}
