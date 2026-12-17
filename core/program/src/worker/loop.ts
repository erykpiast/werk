import { nextAction, recoveryEvents, unblocked } from '@werk/build'
import { buildTicket } from './builder.ts'
import { CoreGone } from './client.ts'
import { LoopStop, type WorkerContext } from './context.ts'
import { mergeTicket } from './merge.ts'

export type LoopEnd = 'ended' | 'stopped'

/** Puts every building or merging ticket of the subtree back to ready, closes the sessions that are open, and records why the loop stopped. */
async function settle(ctx: WorkerContext, reason: string): Promise<void> {
  const { tickets } = await ctx.client.board()
  for (const event of recoveryEvents(tickets, ctx.subtree, reason)) await ctx.client.record(event)
  await ctx.client.record({ type: 'board:run-stopped', reason })
}

/**
 * The merge loop of one run (#build-merge): it takes the placed tickets of the subtree one at a time, builds each in its own worktree, merges the green ones
 * onto the main line, and ends the run when nothing more can build or merge. A loop that stops for any reason puts its tickets back to ready (#build-column-live).
 */
export async function runLoop(ctx: WorkerContext): Promise<LoopEnd> {
  const { client } = ctx
  try {
    const stamp = await client.stamp()
    await client.record({
      type: 'board:run-started',
      subtree: ctx.subtree,
      pid: process.pid,
      commit: stamp.commit,
      ...(stamp.changes ? { changes: stamp.changes } : {}),
    })
    ctx.log(`run ${ctx.run} over #${ctx.subtree} started in process ${process.pid}`)

    // A start that resumes finds what the loop before it left: nothing builds yet, so every building or merging ticket goes back, and builds first (#build-column-live).
    const left = await client.board()
    for (const event of recoveryEvents(left.tickets, ctx.subtree, 'the loop before it stopped')) await client.record(event)

    for (;;) {
      if (ctx.signal.aborted) throw new LoopStop('a person stopped the run')
      const board = await client.board()
      // A ticket that is building and is not one the merge queue sent back has no loop to build it, as when an archived build was restored.
      const orphans = board.tickets.filter(
        (t) => t.id.startsWith(`${ctx.subtree}/`) && t.column === 'building' && !t.archived && !ctx.returned.has(t.id),
      )
      for (const ticket of orphans)
        await client.record({ type: 'board:moved', id: ticket.id, to: 'ready', maker: 'builder-loop', reason: 'no loop builds it' })
      for (const id of unblocked(board.tickets, ctx.subtree)) {
        await client.record({ type: 'board:moved', id, to: 'ready', maker: 'merge-loop', reason: 'every blocker has merged' })
      }
      const action = nextAction((await client.board()).tickets, ctx.subtree)
      if (action.kind === 'end') break
      ctx.log(`${action.kind} ${action.id}`)
      if (action.kind === 'merge') {
        const end = await mergeTicket(ctx, action.id)
        ctx.log(`${action.id}: merge ${end}`)
      } else {
        const end = await buildTicket(ctx, action.id)
        ctx.log(`${action.id}: build ended ${end}`)
      }
    }

    const digest = await client.end()
    ctx.log(digest)
    return 'ended'
  } catch (error) {
    if (error instanceof CoreGone) throw error
    const reason = error instanceof LoopStop ? error.message : `the loop broke: ${(error as Error).message}`
    ctx.log(reason)
    await settle(ctx, reason)
    ctx.log(`run ${ctx.run} stopped: ${reason}`)
    return 'stopped'
  }
}
