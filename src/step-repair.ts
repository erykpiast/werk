/**
 * #val-heldout-judge-wrong-test for a run that ended: one red step of its last final held-out run,
 * which the judge found to have a wrong test, gets a new test and runs once. The result goes into
 * the held-out record of the last merge and into the run digest. No build starts, no judge runs,
 * and the gate stays as it is.
 */
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { appendBoard, foldBoard, readBoard, runHolder } from './board.ts'
import { savedReview } from './card-review-run.ts'
import { afterRepair } from './final-sort-text.ts'
import { evidenceDir, stateOf } from './heldout-evidence.ts'
import { readJudged, readSteps, runHeldout } from './heldout.ts'
import { stepName, stepPrint } from './heldout-text.ts'
import { MAIN_LINE, mainLineTip } from './merge.ts'
import type { InflightWatch } from './prototype.ts'
import { writeDigest } from './run-digest.ts'
import { lastHeldout, lastMerged } from './run-state.ts'
import { repairScripts } from './step-judge.ts'
import { repairDue } from './step-judge-text.ts'

export type RepairRedOptions = {
  run: string
  /** The step's id, such as 01.2. */
  step: string
  repo: string
  boardPath: string
  pipelinePath: string
  alive: (pid: number) => boolean
  timeoutMs: number
  silenceMs: number
  inflight?: InflightWatch
  signal?: AbortSignal
}

/** The label of the newest final held-out run: its repair folder belongs to that pass. */
function finalLabel(cwd: string, run: string): string {
  const dir = evidenceDir(cwd, run)
  const found = existsSync(dir) ? readdirSync(dir).filter((n) => /^final-\d+$/.test(n)) : []
  return found.sort().at(-1) ?? `final-${Date.now()}`
}

/** Refuses with an Error that says why, before any session starts. */
export async function repairRed(cwd: string, o: RepairRedOptions): Promise<{ result: string; detail: string; costUsd: number }> {
  const events = readBoard(o.boardPath)
  const holder = runHolder(foldBoard(events), o.run, o.alive)
  if (holder !== undefined) throw new Error(`werk run ${o.run} is running (pid ${holder}), and it repairs its own tests`)
  const tickets = [...foldBoard(events).tickets.values()].filter((t) => t.run === o.run && !t.archived)
  const last = lastHeldout(events, tickets)
  const after = lastMerged(events, tickets)
  if (!last || !after || !last.commit) throw new Error(`run ${o.run} has no final held-out result on its last merge`)
  const tip = await mainLineTip(o.repo, MAIN_LINE)
  if (tip !== last.commit) throw new Error(`the main line moved since the final held-out run (${last.commit.slice(0, 8)})`)
  const step = readSteps(cwd, o.run).find((s) => s.id === o.step)
  if (!step || !last.failed?.includes(stepName(step))) throw new Error(`step ${o.step} is not red in the last final run of ${o.run}`)
  const judged = readJudged(cwd, o.run)[stepPrint(step)]
  if (judged?.verdict !== 'test') throw new Error(`the judge did not find the test of step ${o.step} wrong`)
  if (!repairDue(judged, judged.verdict)) throw new Error(`the test of step ${o.step} was written again already`)

  const j = { cwd, run: o.run, boardPath: o.boardPath, signal: o.signal }
  const out = await repairScripts(j, [{ step, why: judged.why }], `${finalLabel(cwd, o.run)}-repair`, (steps, label, repair) =>
    runHeldout(cwd, {
      run: o.run,
      steps,
      label,
      repair,
      tip,
      repo: o.repo,
      after,
      timeoutMs: o.timeoutMs,
      silenceMs: o.silenceMs,
      inflight: o.inflight,
      signal: o.signal,
      pipelinePath: o.pipelinePath,
      sessionDir: join(cwd, '.werk', 'runs', `${o.run.replace(/[^A-Za-z0-9_.-]+/g, '-')}-heldout`),
    }),
  )
  if (o.signal?.aborted) throw new Error('stopped: nothing is recorded')
  const v = out.verdicts[0]!
  const result = stateOf(v) as 'pass' | 'fail' | 'not-run'
  const next = afterRepair(last, { id: step.id, name: stepName(step) }, { result, detail: v.detail })
  if (next !== last) appendBoard('ticket.heldout', next, { path: o.boardPath })
  writeDigest(cwd, {
    run: o.run,
    tickets,
    boardPath: o.boardPath,
    pipelinePath: o.pipelinePath,
    review: savedReview(cwd, o.run, o.boardPath),
  })
  return { result, detail: v.detail, costUsd: out.costUsd }
}
