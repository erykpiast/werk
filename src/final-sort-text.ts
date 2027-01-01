/**
 * The pure half of the judge of the final held-out run's red steps. See #val-heldout-final-sort.
 *
 * A final run can turn dozens of steps red from a few causes. The judge reads every red step
 * (#val-heldout-own-leaves), and then the steps with one cause form one group. A shared error
 * line is not a shared cause. The digest lists each group with its steps and its cause, product
 * faults first. A product group files a follow-up (#val-heldout-final-followup).
 *
 * Pure: the groups, the follow-ups to file, the digest lines.
 */
import type { BoardEventMap } from './board.ts'
import type { Cause, JudgedStep, Verdict } from './step-judge-text.ts'
import { VERDICTS } from './step-judge-text.ts'

/** The causes a group can have, in the order the digest lists them. */
export type SortCause = Verdict

export const CAUSE_LABEL: Record<SortCause, string> = {
  product: 'a defect in the product',
  question: 'a card conflict or gap, a question for you',
  step: 'a step that contradicts its cards',
  test: 'a fault in the test',
  environment: 'the environment',
}

/** One group of red steps with one cause. No `cause` when the judge gave none. `summary`: what
 *  the steps share, in one sentence. */
export type RedGroup = { summary: string; steps: string[]; cause?: SortCause; why: string }

/** The judged red steps in groups: the steps that the grouping session named together, split by
 *  their cause, and each other step on its own. In the order of each group's first step. */
export function groupJudged(judged: JudgedStep[], causes: Cause[]): RedGroup[] {
  const causeOf = new Map(causes.flatMap((c) => c.steps.map((id) => [id, c.cause] as const)))
  const groups = new Map<string, RedGroup>()
  for (const s of judged) {
    const shared = s.verdict && causeOf.get(s.id)
    const key = shared ? `${s.verdict}\u0000${shared}` : s.id
    const group = groups.get(key)
    if (group) group.steps.push(s.name)
    else
      groups.set(key, {
        summary: shared ?? (s.why || 'no cause given'),
        steps: [s.name],
        ...(s.verdict ? { cause: s.verdict } : {}),
        why: shared ? s.why : '',
      })
  }
  return [...groups.values()]
}

/** A follow-up of the run: the steps it carries, its text, and whether it is parked with no
 *  builder ever on it. No `text` when its file cannot be read. */
export type Carrier = { steps: string[]; text?: string; noBuilder: boolean }

/** #val-heldout-followup-once: the red steps that have their follow-up, so that no other is
 *  filed. A follow-up carries a step only with the text the step has now: a rewritten step asks
 *  for something else. A parked follow-up that no builder ever had does not count, or nobody gets
 *  the step; a second follow-up is the last one all the same. */
export function coveredSteps(red: { id: string; text: string }[], followUps: Carrier[]): Set<string> {
  return new Set(
    red
      .filter((s) => {
        const has = followUps.filter((f) => f.steps.includes(s.id) && (f.text?.includes(s.text) ?? true))
        return has.some((f) => !f.noBuilder) || has.length > 1
      })
      .map((s) => s.id),
  )
}

/** #val-heldout-final-followup: the follow-ups the final run files. Each group with a product
 *  cause files one, under the source ticket that owns most of its steps (the first step's
 *  ticket on a tie). A step already carried by a follow-up of this run files nothing again, so
 *  a step gets one follow-up per run and the run still ends. */
export function finalFollowUps(
  groups: RedGroup[],
  red: { id: string; ticket: string; name: string }[],
  covered: ReadonlySet<string>,
): { source: string; steps: string[] }[] {
  const byName = new Map(red.map((s) => [s.name, s]))
  const out: { source: string; steps: string[] }[] = []
  for (const g of groups) {
    if (g.cause !== 'product') continue
    const steps = g.steps.flatMap((n) => byName.get(n) ?? []).filter((s) => !covered.has(s.id))
    if (!steps.length) continue
    const count = new Map<string, number>()
    for (const s of steps) count.set(s.ticket, (count.get(s.ticket) ?? 0) + 1)
    const source = [...count].reduce((best, c) => (c[1] > best[1] ? c : best))[0]
    out.push({ source, steps: steps.map((s) => s.id) })
  }
  return out
}

/** #val-heldout-judge-wrong-test: the held-out record of a run after the test of one red step
 *  was written again and ran once. `name` is the step's name in the record. A step still red
 *  changes nothing. A step that is now green or not run leaves the red steps and their groups. */
export function afterRepair(
  last: BoardEventMap['ticket.heldout'],
  step: { id: string; name: string },
  v: { result: 'pass' | 'fail' | 'not-run'; detail: string },
): BoardEventMap['ticket.heldout'] {
  if (v.result === 'fail') return last
  const { failed = [], groups = [], binderErrors = [], passed = [], ...rest } = last
  const red = failed.filter((n) => n !== step.name)
  const left = groups.map((g) => ({ ...g, steps: g.steps.filter((n) => n !== step.name) })).filter((g) => g.steps.length)
  const notRun = v.result === 'not-run' ? [...binderErrors, `${step.name}: ${v.detail}`] : binderErrors
  const green = v.result === 'pass' ? [...passed, step.id] : passed
  return {
    ...rest,
    green: !red.length && !notRun.length,
    ...(red.length ? { failed: red } : {}),
    ...(notRun.length ? { binderErrors: notRun } : {}),
    ...(left.length ? { groups: left } : {}),
    ...(green.length ? { passed: green } : {}),
  }
}

/** The groups in the digest's order: product faults first, then the other causes, then the
 *  groups with no cause named. Larger groups first within one cause. */
export function sortedGroups(groups: RedGroup[]): RedGroup[] {
  const rank = (g: RedGroup) => (g.cause ? VERDICTS.indexOf(g.cause) : VERDICTS.length)
  return [...groups].sort((a, b) => rank(a) - rank(b) || b.steps.length - a.steps.length)
}

/** The digest's lines for the groups: each group with its cause and its steps. */
export function groupLines(groups: RedGroup[]): string[] {
  if (!groups.length) return []
  const lines = [`The red steps have ${groups.length} cause${groups.length === 1 ? '' : 's'}:`, '']
  for (const g of sortedGroups(groups)) {
    const cause = g.cause ? CAUSE_LABEL[g.cause] : 'no cause named'
    // A record on the board from before the judge names the shared `error`, not a summary.
    const summary = g.summary ?? (g as { error?: string }).error
    lines.push(`- ${cause}, ${g.steps.length} step${g.steps.length === 1 ? '' : 's'}: ${summary}${g.why ? ` — ${g.why}` : ''}`)
    for (const s of g.steps) lines.push(`  - red: ${s}`)
  }
  lines.push('')
  return lines
}
