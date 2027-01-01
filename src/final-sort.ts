/**
 * The judge of the final held-out run's red steps. See #val-heldout-final-sort.
 *
 * The judge reads every red step, as it does in a ticket's build (#val-heldout-own-leaves), in a
 * throwaway tree of the main line. A step that it rewrites runs again, and is judged again when
 * it is still red. A test that it finds wrong is written again and runs once
 * (#val-heldout-judge-wrong-test). Then the steps with one cause form one group, which one more arbiter session
 * names. The groups go into the digest, and the product groups file follow-ups
 * (#val-heldout-final-followup).
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { askArbiter } from './arbiter.ts'
import type { Session } from './build.ts'
import { groupJudged } from './final-sort-text.ts'
import type { RedGroup } from './final-sort-text.ts'
import { evidenceFile, OUTPUT_FILE } from './heldout-evidence.ts'
import { inPool, readJudged, sessionStep } from './heldout.ts'
import { stepName, stepPrint, WRITERS_AT_ONCE } from './heldout-text.ts'
import type { Step, StepVerdict } from './heldout-text.ts'
import { MAIN_LINE, mainLineTip } from './merge.ts'
import { runGit, runHeadless } from './prototype.ts'
import { reap } from './reap.ts'
import { repairScripts, settleStep, type Judge, type RepairRun, type Settled } from './step-judge.ts'
import { groupPrompt, parseCauses } from './step-judge-text.ts'
import type { JudgedStep } from './step-judge-text.ts'

export type { RedGroup } from './final-sort-text.ts'

/** A red step of the final run: what its test saw, what its ticket's builder reported, and, for
 *  a step that was green before, the commits since then. */
export type FinalRed = Step & { detail: string; report?: string; since?: string }

export type FinalJudged = {
  groups: RedGroup[]
  /** The steps still red, a rewritten one with its new text. */
  red: Step[]
  /** Rewritten steps that the test writer could not run: not run, not red. */
  notRun: StepVerdict[]
  costUsd: number
}

export async function judgeFinal(
  cwd: string,
  o: {
    judge: Judge
    label: string
    red: FinalRed[]
    /** The red steps that have their follow-up already: a product fault stays judged. */
    covered: ReadonlySet<string>
    /** Run rewritten steps on the tree of the final run; with `reasons`, write their tests
     *  again first. */
    rerun: (steps: Step[], label: string, reasons?: Record<string, string>) => ReturnType<RepairRun>
    /** The merged ticket the final run follows, for the sessions' steps in the pipeline log. */
    after?: string
    tip?: string
    mainLine?: string
    repo?: string
  },
): Promise<FinalJudged> {
  const j = o.judge
  if (!o.red.length) return { groups: [], red: [], notRun: [], costUsd: 0 }
  const plain = o.red.map(({ id, ticket, text }): Step => ({ id, ticket, text }))
  const bare = (why: string): FinalJudged => ({
    groups: groupJudged(
      plain.map((s) => ({ id: s.id, name: stepName(s), why })),
      [],
    ),
    red: plain,
    notRun: [],
    costUsd: 0,
  })
  const repo = o.repo ?? cwd
  const tree = mkdtempSync(join(tmpdir(), 'werk-heldout-judge-'))
  try {
    let tip: string
    try {
      tip = o.tip ?? (await mainLineTip(repo, o.mainLine ?? MAIN_LINE))
    } catch (e) {
      return bare(`no tree of the main line to read: ${e instanceof Error ? e.message : String(e)}`)
    }
    const add = await runGit(repo, ['worktree', 'add', '--detach', tree, tip])
    if (add.code !== 0) return bare(`no tree of the main line to read: ${add.stderr.trim()}`)
    mkdirSync(j.sessionDir, { recursive: true })
    let costUsd = 0
    const session: Session = async (name, prompt, tools, extra) => {
      const transcript = join(j.sessionDir, `${name}.jsonl`)
      const out = await sessionStep(
        cwd,
        { sessionDir: j.sessionDir, ticket: o.after ?? `${j.run}/${o.label}`, name, pipelinePath: j.pipelinePath },
        transcript,
        () =>
          runHeadless(tree, prompt, {
            timeoutMs: j.timeoutMs,
            silenceMs: j.silenceMs,
            signal: j.signal,
            tools,
            onlyTools: extra.onlyTools,
            role: extra.role,
            logPath: transcript,
            // The judge's cards are outside the tree.
            ...(extra.dirs?.length ? { extraArgs: ['--add-dir', ...extra.dirs] } : {}),
          }),
      )
      costUsd += out.costUsd ?? 0
      return out
    }
    const outputOf = (label: string, id: string, detail: string) => {
      const file = evidenceFile(cwd, j.run, label, id, OUTPUT_FILE)
      return [detail, file ? readFileSync(file, 'utf8') : ''].filter(Boolean).join('\n\n')
    }
    /** What became of each red step, by id. */
    const settled = new Map<string, Settled>()
    const settle = async (step: Step, red: FinalRed, output: string, label: string) => {
      const before = readJudged(cwd, j.run)[stepPrint(step)]
      // A question asked once stands, and a product fault that a follow-up carries files nothing
      // again: neither is judged again.
      if (before?.action === 'question' || (before?.action === 'product' && o.covered.has(step.id)))
        return settled.set(step.id, { action: before.action, ruling: before, costUsd: 0 })
      const r = await settleStep(j, {
        step,
        output,
        session,
        label,
        ...(red.report ? { report: red.report } : {}),
        ...(red.since ? { since: red.since } : {}),
      })
      costUsd += r.costUsd
      return settled.set(step.id, r)
    }
    await inPool(o.red, WRITERS_AT_ONCE, false, async (red) => {
      const step = plain.find((s) => s.id === red.id)!
      if (!j.signal?.aborted) await settle(step, red, outputOf(o.label, red.id, red.detail), o.label)
    })

    // A rewritten step runs again on the same tree, and one still red is judged again: a step
    // that its second test rules out too is dropped, not rewritten once more.
    const rewritten = [...settled.values()].flatMap((r) => (r.action === 'rewritten' && r.step ? [r.step] : []))
    const green = new Set<string>()
    const notRun: StepVerdict[] = []
    if (rewritten.length && !j.signal?.aborted) {
      const label = `${o.label}-judged`
      const again = await o.rerun(rewritten, label)
      costUsd += again.costUsd
      for (const v of again.verdicts) {
        if (v.result === 'pass') green.add(v.id)
        else if (v.result !== 'fail') notRun.push(v)
      }
      for (const v of again.verdicts.filter((x) => x.result === 'fail')) {
        if (j.signal?.aborted) break
        const red = o.red.find((s) => s.id === v.id)!
        await settle(rewritten.find((s) => s.id === v.id)!, red, outputOf(label, v.id, v.detail), label)
      }
    }
    // #val-heldout-judge-wrong-test: all in one held-out run, so no two writers race for the
    // kept tests. A step still red stays with its cause, and is not judged again.
    const repairs = plain.flatMap((s) => {
      const why = settled.get(s.id)?.repair
      return why ? [{ step: rewritten.find((r) => r.id === s.id) ?? s, why }] : []
    })
    if (repairs.length && !j.signal?.aborted) {
      const again = await repairScripts(j, repairs, `${o.label}-repair`, o.rerun)
      costUsd += again.costUsd
      for (const v of again.verdicts) {
        if (v.result === 'pass') green.add(v.id)
        else if (v.result !== 'fail') notRun.push(v)
      }
    }
    const gone = (id: string) => green.has(id) || notRun.some((v) => v.id === id) || settled.get(id)?.action === 'dropped'
    const red = plain.filter((s) => !gone(s.id)).map((s) => rewritten.find((r) => r.id === s.id) ?? s)
    const judged = red.map((s): JudgedStep => {
      const r = settled.get(s.id)
      const verdict = r && r.action !== 'unjudged' && r.action !== 'rewritten' ? r.ruling?.verdict : undefined
      return { id: s.id, name: stepName(s), ...(verdict ? { verdict } : {}), why: r?.ruling?.why ?? '' }
    })
    const named = judged.filter((s) => s.verdict)
    const causes =
      named.length > 1 && !j.signal?.aborted
        ? await askArbiter(session, `judge-${o.label}-causes`, groupPrompt(named), (text) => {
            const found = parseCauses(
              text,
              named.map((s) => s.id),
            )
            return found.length ? { answer: found } : { refused: 'the answer named no group' }
          })
        : undefined
    return { groups: groupJudged(judged, causes ?? []), red, notRun, costUsd }
  } finally {
    // #build-folder-reap
    reap([tree])
    const removed = await runGit(repo, ['worktree', 'remove', '--force', tree])
    if (removed.code !== 0) {
      rmSync(tree, { recursive: true, force: true })
      await runGit(repo, ['worktree', 'prune'])
    }
  }
}
