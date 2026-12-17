import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { HeldLine } from '@werk/board'
import { ticketWord } from '@werk/build'
import { mapPaths } from '../mapfolder.ts'
import type { WorkerContext } from './context.ts'
import { freshSteps } from './held-author.ts'
import { heldRun } from './held-run.ts'
import { readState, readSteps, writeState } from './held-store.ts'
import { tipOf } from './repo.ts'

/**
 * The final held-out run (#val-heldout-g2): when nothing more can build or merge, and before G2 opens, every merged ticket's steps run on the tip of the main line. A step whose source card
 * changed goes back to the step author first (#val-heldout-fresh). The run binds only the steps that have no test yet, and runs every kept test (#val-heldout-rebind-red). Its red and not-run steps
 * are recorded on the ticket for the digest, and the run files nothing and moves no ticket: G2 does not wait for the result. A step that left the gate in a ticket's build is not run again.
 */
export async function finalHeldRun(ctx: WorkerContext): Promise<void> {
  const { client } = ctx
  const { tickets } = await client.board()
  const merged = tickets.filter((ticket) => ticket.id.startsWith(`${ctx.subtree}/`) && ticket.column === 'done' && ticket.archived === undefined)
  for (const ticket of merged) {
    if (ctx.signal.aborted) return
    const word = ticketWord(ticket.id)
    // A ticket with no steps has nothing to run.
    if ((readSteps(ctx.root, word) ?? []).length === 0) continue
    const step = `${ctx.run}.final.${word}`
    const logBase = join(mapPaths(ctx.root).folder, 'transcripts', `${ctx.run}.${word}.final`)
    const range = ctx.ports.claim(`final held-out run of ${ticket.id}`)
    const shots = mkdtempSync(join(tmpdir(), 'werk-shots-'))
    try {
      await client.stepStart(step, 'held-out', `final held-out run of ${ticket.id}`)
      const started = Date.now()
      const refreshed = await freshSteps({
        client,
        harness: ctx.harness,
        runner: ctx.runner,
        root: ctx.root,
        word,
        ticket: ticket.id,
        parent: step,
        range,
        logBase,
        signal: ctx.signal,
      })
      const state = readState(ctx.root, word)
      const live = refreshed.steps.filter((held) => state.left[held.id] === undefined && !refreshed.unrewritten.has(held.id))
      const run =
        live.length === 0
          ? { runs: new Map(), base: new Map(), bound: [] as string[] }
          : await heldRun({
              client,
              runner: ctx.runner,
              harness: ctx.harness,
              repo: ctx.repo,
              main: ctx.main,
              ticket: ticket.id,
              root: ctx.root,
              word,
              candidate: ctx.repo,
              commit: tipOf(ctx.repo, ctx.main),
              final: true,
              steps: live,
              state,
              step,
              range,
              shots,
              logBase,
              signal: ctx.signal,
            })
      const lines: HeldLine[] = []
      for (const held of refreshed.steps) {
        if (state.left[held.id] !== undefined) continue
        const unrewritten = refreshed.unrewritten.get(held.id)
        const result = unrewritten === undefined ? run.runs.get(held.id) : undefined
        if (unrewritten !== undefined) lines.push({ step: held.id, text: held.text, result: 'not-run', note: unrewritten })
        else if (result === undefined) lines.push({ step: held.id, text: held.text, result: 'not-run', note: 'no test was bound for it' })
        else if (result.result === 'green') lines.push({ step: held.id, text: held.text, result: 'green', note: '' })
        else if (result.result === 'red') lines.push({ step: held.id, text: held.text, result: 'red', note: result.seen })
        else lines.push({ step: held.id, text: held.text, result: 'not-run', note: result.note })
      }
      if (ctx.signal.aborted) return
      // The steps that got a kept test stay bound. Nothing else of the state changes: the final run moves no step out of the gate.
      if (run.bound.length > 0) writeState(ctx.root, word, { ...state, bound: [...new Set([...state.bound, ...run.bound])] })
      await client.record({ type: 'board:held-final', id: ticket.id, lines })
      const reds = lines.filter((line) => line.result === 'red').length
      await client.stepEnd(step, {
        wallMs: Date.now() - started,
        result: reds > 0 ? 'red' : 'green',
        ...(reds > 0 ? { gate: 'held-out', cause: 'code' } : {}),
      })
    } finally {
      rmSync(shots, { recursive: true, force: true })
      range.release()
    }
  }
}
