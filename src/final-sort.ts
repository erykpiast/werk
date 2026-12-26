/**
 * The sort of the final held-out run's red steps. See #val-heldout-final-sort.
 *
 * Red steps whose output ends in the same error line form one group. One agent session per
 * group, through the one pipeline agent runner (#pipe-agent-runner), reads one step's output
 * and the code it names in a throwaway tree of the main line, and names the cause. The sort
 * files no ticket, holds no step and changes no file (#val-heldout-g2): its groups go only into
 * the digest.
 */
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { groupReds, parseSort, sortPrompt } from './final-sort-text.ts'
import type { RedGroup, SortStep } from './final-sort-text.ts'
import { sessionStep } from './heldout.ts'
import { MAIN_LINE, mainLineTip } from './merge.ts'
import { runGit, runHeadless } from './prototype.ts'
import { reap } from './reap.ts'
import type { GraphNode } from './types.ts'

export type { RedGroup, SortStep } from './final-sort-text.ts'

/** The session only reads: it may not change the tree it sorts in. */
const SORT_TOOLS = ['Read', 'Grep', 'Glob']

/** Group the red steps and name a cause for each group. A group whose session fails, or whose
 *  answer cannot be read, keeps its steps and error with no cause. With no tree to read in, every
 *  group says so and no session starts. */
export async function sortFinal(
  cwd: string,
  o: {
    run: string
    label: string
    red: SortStep[]
    /** The decided cards a step's ticket builds, for the session to judge the step against. */
    cardsOf: (ticket: string) => GraphNode[]
    timeoutMs: number
    silenceMs: number
    sessionDir: string
    /** The merged ticket the final run follows, for the session's step in the pipeline log. */
    after?: string
    tip?: string
    mainLine?: string
    repo?: string
    signal?: AbortSignal
    pipelinePath?: string
  },
): Promise<{ groups: RedGroup[]; costUsd: number }> {
  const groups = groupReds(o.red)
  if (!groups.length) return { groups: [], costUsd: 0 }
  const bare = (why: string): RedGroup[] => groups.map((g) => ({ error: g.error, steps: g.steps.map((s) => s.name), why }))
  const repo = o.repo ?? cwd
  const tree = mkdtempSync(join(tmpdir(), 'werk-heldout-sort-'))
  try {
    let tip: string
    try {
      tip = o.tip ?? (await mainLineTip(repo, o.mainLine ?? MAIN_LINE))
    } catch (e) {
      return { groups: bare(`no tree of the main line to read: ${e instanceof Error ? e.message : String(e)}`), costUsd: 0 }
    }
    const add = await runGit(repo, ['worktree', 'add', '--detach', tree, tip])
    if (add.code !== 0) return { groups: bare(`no tree of the main line to read: ${add.stderr.trim()}`), costUsd: 0 }
    mkdirSync(o.sessionDir, { recursive: true })
    const named = await Promise.all(
      groups.map(async (g, i) => {
        const base: RedGroup = { error: g.error, steps: g.steps.map((s) => s.name), why: '' }
        if (o.signal?.aborted) return { group: { ...base, why: 'the run stopped before the sort' }, costUsd: 0 }
        const name = `heldout-sort-${o.label}-${i + 1}`
        const transcript = join(o.sessionDir, `${name}.jsonl`)
        const out = await sessionStep(
          cwd,
          { sessionDir: o.sessionDir, ticket: o.after ?? `${o.run}/${o.label}`, name, pipelinePath: o.pipelinePath },
          transcript,
          () =>
            runHeadless(tree, sortPrompt({ error: g.error, steps: g.steps, cards: o.cardsOf(g.steps[0].ticket) }), {
              timeoutMs: o.timeoutMs,
              silenceMs: o.silenceMs,
              signal: o.signal,
              tools: SORT_TOOLS,
              onlyTools: true,
              role: 'red-sorter',
              logPath: transcript,
            }),
        )
        const costUsd = out.costUsd ?? 0
        if (out.error) return { group: { ...base, why: `the sort session failed: ${out.error}` }, costUsd }
        return { group: { ...base, ...parseSort(out.result ?? '') }, costUsd }
      }),
    )
    return { groups: named.map((n) => n.group), costUsd: named.reduce((a, n) => a + n.costUsd, 0) }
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
