import { budgetSpent, plan, recoveryEvents, unblocked, usd } from '@werk/build'
import { buildTicket } from './builder.ts'
import { CoreGone } from './client.ts'
import { LoopStop, type WorkerContext } from './context.ts'
import { waitHealthy } from './machine.ts'
import { finalHeldRun } from './held-final.ts'
import { mergeTicket } from './merge.ts'
import { NoMainLine } from './repo.ts'
import { reviewRun } from './run-review.ts'

export type LoopEnd = 'ended' | 'stopped'

/** Puts every building or merging ticket of the subtree back to ready, closes the sessions that are open, and records why the loop stopped. */
async function settle(ctx: WorkerContext, reason: string): Promise<void> {
  const { tickets } = await ctx.client.board()
  for (const event of recoveryEvents(tickets, ctx.subtree, reason)) await ctx.client.record(event)
  await ctx.client.record({ type: 'board:run-stopped', reason })
}

/** How often the loop looks at the board while builds run: an archive, a trigger or a merge that a build made ready is seen within this time. */
const WATCH_MS = 500

/**
 * The merge loop of one run (#build-merge): it builds up to three tickets at once, each in its own worktree (#build-parallel), takes the green ones through the
 * merge queue one at a time onto the main line, and ends the run when nothing more can build or merge. A loop that stops for any reason puts its tickets back
 * to ready (#build-column-live).
 */
export async function runLoop(outer: WorkerContext): Promise<LoopEnd> {
  // Builds and merges stop together: with the loop's signal, or when the loop itself breaks.
  const stop = new AbortController()
  const onStop = () => stop.abort()
  if (outer.signal.aborted) onStop()
  outer.signal.addEventListener('abort', onStop, { once: true })
  const ctx: WorkerContext = { ...outer, signal: stop.signal }
  const { client } = ctx
  const running = new Map<string, Promise<void>>()
  let broken: unknown
  try {
    const stamp = await client.stamp()
    await client.record({
      type: 'board:run-started',
      subtree: ctx.subtree,
      pid: process.pid,
      commit: stamp.commit,
      ...(ctx.plan === undefined ? {} : { plan: ctx.plan }),
      ...(ctx.budget === undefined ? {} : { budget: ctx.budget }),
      ...(stamp.changes ? { changes: stamp.changes } : {}),
    })
    ctx.log(`run ${ctx.run} over #${ctx.subtree} started in process ${process.pid}`)

    // A start that resumes finds what the loop before it left: nothing builds yet, so every building or merging ticket goes back, and builds first (#build-column-live).
    const left = await client.board()
    for (const event of recoveryEvents(left.tickets, ctx.subtree, 'the loop before it stopped')) await client.record(event)

    // A build error of its own parks its ticket. Only a missing core or a missing main line stops the run (#build-watchdog).
    const park = async (id: string, error: unknown) => {
      const reason = `stuck: the build broke: ${(error as Error).message}`
      ctx.log(`${id}: ${reason}`)
      const ticket = await client.ticket(id)
      if (ticket.session) await client.record({ type: 'board:session-ended', id, session: ticket.session.id })
      if (ticket.column === 'building' || ticket.column === 'ready')
        await client.record({ type: 'board:moved', id, to: 'blocked', maker: 'builder-loop', reason })
    }
    const launch = (id: string) => {
      const job = buildTicket(ctx, id).then(
        async (end) => {
          ctx.log(`${id}: build ended ${end}`)
          // A build that ended outside its code makes the run wait for a healthy machine before the ticket builds again (#build-machine-healthy).
          if (end === 'outside') await waitHealthy(ctx)
        },
        async (error) => {
          if (error instanceof CoreGone || error instanceof NoMainLine) {
            broken ??= error
            return
          }
          await park(id, error).catch((again) => {
            broken ??= again
          })
        },
      )
      running.set(
        id,
        job.finally(() => running.delete(id)),
      )
    }

    for (;;) {
      if (broken) throw broken
      if (ctx.signal.aborted) throw new LoopStop('a person stopped the run')
      const board = await client.board()
      for (const id of unblocked(board.tickets, ctx.subtree)) {
        await client.record({ type: 'board:moved', id, to: 'ready', maker: 'merge-loop', reason: 'every blocker has merged' })
      }
      const front = new Set([...ctx.conflicts].filter(([, count]) => count > 0).map(([id]) => id))
      const next = plan((await client.board()).tickets, ctx.subtree, new Set(running.keys()), new Set(ctx.returned.keys()), front)
      if (next.merge !== undefined) {
        ctx.log(`merge ${next.merge}`)
        const end = await mergeTicket(ctx, next.merge)
        ctx.log(`${next.merge}: merge ${end}`)
        continue
      }
      // A ticket that a person triggered and the cap or a shared module refuses goes back to ready.
      for (const id of next.refuse) {
        await client.record({
          type: 'board:moved',
          id,
          to: 'ready',
          maker: 'builder-loop',
          reason: 'the run could not start it: the cap or a module it shares holds it',
        })
      }
      // A run past its budget starts no new build. The builds in flight finish and merge, and a ticket that the merge queue sent back is one of them (#build-run-budget).
      let build = next.build
      let withheld = 0
      const run = board.runs.find((r) => r.id === ctx.run)
      if (run && budgetSpent(run.budget, run.cost)) {
        const fresh = build.filter((id) => !ctx.returned.has(id))
        withheld = fresh.length
        build = build.filter((id) => ctx.returned.has(id))
        if (withheld > 0 && run.budgetSpent === undefined) {
          ctx.log(`the run budget of ${usd(run.budget as number)} is spent (${usd(run.cost)}): no new build starts`)
          await client.record({ type: 'board:budget-spent', spent: run.cost })
        }
        for (const id of fresh) {
          // A ticket that a person triggered is in building with no build, and goes back to ready. A ready ticket stays.
          const ticket = (await client.board()).tickets.find((t) => t.id === id)
          if (ticket?.column === 'building')
            await client.record({
              type: 'board:moved',
              id,
              to: 'ready',
              maker: 'builder-loop',
              reason: 'the run budget is spent: no new build starts',
            })
        }
      }
      // No build starts while the run waits for a healthy machine (#build-machine-healthy).
      for (const id of ctx.waiters.count > 0 ? [] : build) {
        ctx.log(`build ${id}`)
        launch(id)
      }
      if ((next.end || (withheld > 0 && build.length === 0 && next.refuse.length === 0)) && running.size === 0) break
      await Promise.race([...running.values(), Bun.sleep(WATCH_MS)])
    }

    // Before G2 opens, the held-out set runs once more on the final tree. Its red and not-run steps go into the digest, and G2 does not wait for them (#val-heldout-g2).
    await finalHeldRun(ctx).catch((error) => {
      if (error instanceof CoreGone) throw error
      ctx.log(`the final held-out run broke: ${(error as Error).message}`)
    })
    // Before G2 opens, the run's decisions become proposed cards and a review agent reworks them (#build-run-review).
    const report = await reviewRun(ctx)
    const digest = await client.end(report)
    ctx.log(digest)
    return 'ended'
  } catch (error) {
    if (error instanceof CoreGone) throw error
    const reason = error instanceof LoopStop ? error.message : `the loop broke: ${(error as Error).message}`
    ctx.log(reason)
    stop.abort()
    // The builds that run end with the signal, and each puts its own ticket back before the rest is settled.
    await Promise.allSettled(running.values())
    await settle(ctx, reason)
    ctx.log(`run ${ctx.run} stopped: ${reason}`)
    return 'stopped'
  } finally {
    outer.signal.removeEventListener('abort', onStop)
  }
}
