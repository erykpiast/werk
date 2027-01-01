import { alive } from '../board-routes.ts'
import { psProbe } from '../overseer.ts'
import { paths, projectRoot } from '../project.ts'
import { HELDOUT_SILENCE_MS } from '../run.ts'
import { repairRed } from '../step-repair.ts'
import { targetFor } from '../target.ts'
import { registerVerb } from '../verbs.ts'

const USAGE = 'heldout repair <run> <step>'

/** `werk heldout repair`: see #val-heldout-judge-wrong-test. */
registerVerb({
  name: 'heldout',
  summary: `${USAGE}   in a run that ended, write the test of one red step again and run it once (#val-heldout-judge-wrong-test)`,
  run: async ({ positional }) => {
    const [sub, run, step] = positional
    if (sub !== 'repair' || !run || !step) throw new Error(`heldout takes: werk ${USAGE}`)
    const t = targetFor()
    if ('error' in t) throw new Error(t.error)
    const stop = new AbortController()
    process.on('SIGTERM', () => stop.abort())
    process.on('SIGINT', () => stop.abort())
    const out = await repairRed(projectRoot(), {
      run,
      step,
      repo: t.repo,
      boardPath: paths.board,
      pipelinePath: paths.pipeline,
      alive,
      // The same limits as a `werk run` with no flags.
      timeoutMs: 600_000,
      silenceMs: HELDOUT_SILENCE_MS,
      inflight: { probe: psProbe, flatMs: HELDOUT_SILENCE_MS, everyMs: 5000 },
      signal: stop.signal,
    })
    const word = out.result === 'pass' ? 'green' : out.result === 'fail' ? 'still red' : 'not run'
    return [`step ${step}: ${word}, $${out.costUsd.toFixed(2)}`, ...(out.result === 'pass' ? [] : [out.detail])]
  },
})
