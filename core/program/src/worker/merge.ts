import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CONFLICT_LIMIT, failureText, ticketWord, unblocked } from '@werk/build'
import { type CheckRun, runCheck } from './checks.ts'
import type { WorkerContext } from './context.ts'
import { LoopStop } from './context.ts'
import { abortMerge, checkedOut, gitIn, mergeIn, removeWorktree, tipOf, worktreeDetached } from './repo.ts'

export type MergeEnd = 'done' | 'building' | 'ready' | 'blocked'

const TAIL = 4000

/**
 * The merge queue takes one merging ticket (#build-merge): the branch merges with the main line's tip in a temporary worktree, the ticket's checks run there once
 * each, and the main line moves only from the value it had when the merge started. A red check does not stop the merge: it files a follow-up (#build-merge-red).
 * A conflict, or a main line that moved, sends the ticket back to building.
 */
export async function mergeTicket(ctx: WorkerContext, id: string): Promise<MergeEnd> {
  const { client } = ctx
  const ticket = await client.ticket(id)
  const brief = await client.brief(id)
  const move = (to: string, maker: string, reason: string) => client.record({ type: 'board:moved', id, to, maker, reason })

  const branch = ticket.branch
  if (!branch || gitIn(ctx.repo, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`]).code !== 0) {
    await move('ready', 'merge-loop', 'the ticket has no branch to merge')
    return 'ready'
  }

  // One merge for each build of the ticket, so a ticket that came back has a new step.
  const step = `${ticketWord(id)}.m${ticket.builds}`
  const started = Date.now()
  await client.stepStart(step, 'merge', `merge of ${id}`)
  const finish = (result: string, cause?: string) =>
    client.stepEnd(step, { wallMs: Date.now() - started, result, ...(result === 'red' ? { gate: 'merge', cause: cause ?? 'conflict' } : {}) })

  /** Sends the ticket back to building. The tenth conflict in a row parks it as stuck instead, and the tickets that need it stay blocked (#build-stuck-park). */
  const sendBack = async (why: string): Promise<MergeEnd> => {
    const count = (ctx.conflicts.get(id) ?? 0) + 1
    ctx.conflicts.set(id, count)
    await move('building', 'merge-loop', why)
    await finish('red', 'conflict')
    if (count < CONFLICT_LIMIT) return 'building'
    ctx.returned.delete(id)
    ctx.conflicts.delete(id)
    await move('blocked', 'builder-loop', `stuck: the merge conflicted ${CONFLICT_LIMIT} times in a row`)
    return 'blocked'
  }

  const tipBefore = tipOf(ctx.repo, ctx.main)
  const tree = mkdtempSync(join(tmpdir(), 'werk-merge-'))
  const ports = ctx.ports.claim(`merge of ${id}`)
  try {
    worktreeDetached(ctx.repo, tree, tipBefore)
    const merged = mergeIn(tree, branch, `werk: merge ${id}`)
    if (!merged.clean) {
      abortMerge(tree)
      const failure = failureText('the merge with the main line', `conflict in ${merged.files.join(', ')}\n${merged.output}`)
      ctx.returned.set(id, failure)
      return await sendBack(`a conflict with the main line in ${merged.files.join(', ')}`)
    }

    // The checks run once each on the merged tree. A red check is kept for the follow-up and does not stop the merge.
    const red: CheckRun[] = []
    for (const target of brief.checks) {
      const checkStep = `${step}.check-${target}`
      await client.stepStart(checkStep, 'check', `make ${target}`, step)
      const run = await runCheck(ctx.runner, tree, target, ctx.signal, ports)
      const green = run.code === 0
      await client.stepEnd(checkStep, {
        wallMs: run.wallMs,
        result: green ? 'green' : 'red',
        ...(green ? {} : { gate: 'merge-check', cause: run.couldNotRun ? 'infra' : 'code' }),
        ...(run.code === null ? {} : { exitCode: run.code }),
        detail: { kind: 'check', text: run.output },
      })
      if (ctx.signal.aborted) throw new LoopStop('the loop was told to stop during a merge')
      if (!green) red.push(run)
    }

    const merge = tipOf(tree, 'HEAD')
    if (merge !== tipBefore && !(await moveMainLine(ctx, merge, tipBefore))) {
      ctx.returned.set(id, failureText('the merge', `the main line ${ctx.main} moved while the merge ran: its tip is merged into the branch again`))
      return await sendBack('the main line moved during the merge')
    }

    ctx.conflicts.delete(id)
    await move('done', 'merge-loop', red.length > 0 ? `merged with red checks: ${red.map((r) => `make ${r.target}`).join(', ')}` : 'merged')
    await finish('green')
    // The tickets that waited only on this one are ready now.
    for (const waiting of unblocked((await client.board()).tickets, ctx.subtree)) {
      await client.record({
        type: 'board:moved',
        id: waiting,
        to: 'ready',
        maker: 'merge-loop',
        reason: `every blocker has merged: ${id} was the last`,
      })
    }
    if (red.length > 0) {
      const filed = await client.followUp(
        id,
        red.map((r) => ({ name: r.target, tail: r.output.slice(-TAIL) })),
      )
      ctx.log(`${id}: merged with ${red.length} red check${red.length === 1 ? '' : 's'}: follow-up ${filed}`)
    }
    return 'done'
  } finally {
    removeWorktree(ctx.repo, tree)
    ports.release()
  }
}

/**
 * Moves the main line to the merge commit, but only from the value it had when the merge started. The checkout of the main line follows by fast-forward;
 * a checkout whose local changes block that stops the loop, and nothing moves. Returns false when the main line moved in between.
 */
async function moveMainLine(ctx: WorkerContext, merge: string, tipBefore: string): Promise<boolean> {
  if (checkedOut(ctx.repo) === ctx.main) {
    const forward = gitIn(ctx.repo, ['merge', '--ff-only', merge])
    if (forward.code === 0) return true
    if (tipOf(ctx.repo, ctx.main) !== tipBefore) return false
    throw new LoopStop(`the checkout of ${ctx.main} cannot fast-forward: ${forward.err || forward.out}`)
  }
  return gitIn(ctx.repo, ['update-ref', `refs/heads/${ctx.main}`, merge, tipBefore]).code === 0
}
