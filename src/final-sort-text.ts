/**
 * The pure half of the sort of the final held-out run's red steps. See #val-heldout-final-sort.
 *
 * A final run can turn dozens of steps red from a few causes. Red steps whose output ends in
 * the same error line form one group; one agent session per group reads one step's output and
 * the code it names, and names the cause. The digest lists each group with its steps, its
 * error and its cause, product defects first. The sort changes no step; a product group files
 * a follow-up (#val-heldout-final-followup).
 *
 * Pure: the error line of an output, the groups, the prompt, the answer, the follow-ups to
 * file, the digest lines.
 */
import { extractJson } from './grade-parse.ts'
import { NO_QUESTIONS, renderCards } from './loop-prompt.ts'
import type { GraphNode } from './types.ts'

/** The four causes a group can have, in the order the digest lists them. */
export const SORT_CAUSES = ['product', 'test', 'step', 'environment'] as const
export type SortCause = (typeof SORT_CAUSES)[number]

export const CAUSE_LABEL: Record<SortCause, string> = {
  product: 'a defect in the product',
  test: 'a fault in the test',
  step: 'a step that contradicts its cards',
  environment: 'the environment',
}

/** One red step of the final run: its name for a person, its text, and what its test printed. */
export type SortStep = { id: string; ticket: string; name: string; text: string; output: string }

/** One group of red steps that end in the same error. No cause when the session named none. */
export type RedGroup = { error: string; steps: string[]; cause?: SortCause; why: string }

// biome-ignore lint/suspicious/noControlCharactersInRegex: the escape code is the match
const ANSI = /\u001b\[[0-9;]*[A-Za-z]/g

/** The summary lines a test runner prints after the error: they end every red output alike,
 *  so they cannot tell two errors apart. */
const SUMMARY = [
  /^\d+ (pass|fail|skip|todo|expect\(\) calls?|tests?|passed|failed|flaky|skipped|did not run)\b/i,
  /^Ran \d+ tests?\b/i,
  /^(Tests?|Test Files|Suites?|Duration|Time|Snapshots|Start at)\s*[:\s]\s*\d/i,
  /^error: script ".*" exited with code \d+/i,
  /^exit (code|status)\b/i,
  /^-+$|^=+$/,
  /^(bun|npm|pnpm|yarn) (test|run)\b/i,
  /^To open last HTML report run:/i,
  /^npx playwright show-report/i,
  /^Serving HTML report at/i,
  // The name of each failed test, a stack frame, and a line of source the runner quotes: they
  // differ from step to step for the same error.
  /^\((fail|pass|skip|todo)\)/i,
  /^[✗✘×✓]\s/,
  /^\d+\) \[/,
  /^\[[a-z]+\] ›/i,
  /^at\s/,
  /^\d+\s*\|/,
  /^[\^~]+$/,
]

const ERROR_WORD = /error|fail|exception|assert|expect|not a function|undefined|cannot|unable|refused|timed? ?out|unknown|missing|invalid/i

/** One line, with the parts that differ between two runs of the same error taken out: colour
 *  codes, durations, temp paths and line and column numbers. */
export function normalLine(line: string): string {
  return line
    .replace(ANSI, '')
    .replace(/\[\d+(\.\d+)?\s*m?s\]/g, '')
    .replace(/\b\d+(\.\d+)?\s*m?s\b/g, '')
    .replace(/(\/private)?\/(tmp|var\/folders)\/[^\s:'")]+/g, '<tmp>')
    .replace(/:\d+:\d+\b/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** The error line an output ends in: from the end, past blank lines and the runner's summary,
 *  the first line that names an error. With none, the last line that is not a summary. */
export function errorLine(output: string): string {
  const lines = output
    .split('\n')
    .map(normalLine)
    .filter((l) => l && !SUMMARY.some((r) => r.test(l)))
  for (let i = lines.length - 1; i >= 0; i--) if (ERROR_WORD.test(lines[i])) return lines[i]
  return lines.at(-1) ?? '(no output)'
}

/** Red steps whose output ends in the same error line, one group each, in the order the first
 *  step of each group was red. */
export function groupReds(steps: SortStep[]): { error: string; steps: SortStep[] }[] {
  const groups = new Map<string, SortStep[]>()
  for (const s of steps) {
    const e = errorLine(s.output)
    groups.set(e, [...(groups.get(e) ?? []), s])
  }
  return [...groups].map(([error, list]) => ({ error, steps: list }))
}

/** How much of the step's output the session reads. The error is at its end. */
export const OUTPUT_TAIL = 12_000

/** The session that names the cause of one group: it reads the output of the group's first step
 *  and the code that output names, in a tree of the main line, against the step's cards. */
export function sortPrompt(p: { error: string; steps: SortStep[]; cards: GraphNode[] }): string {
  const first = p.steps[0]
  const output = first.output.length > OUTPUT_TAIL ? `…${first.output.slice(-OUTPUT_TAIL)}` : first.output
  return `You sort a red result of a held-out test run. The run tested the merged product on the main line. Each step below is a Given/When/Then scenario that a test checks, and every one of these steps ended in the same error:

${p.error}

Read the output of the first step, then read the code and the test files the output names, in this folder. Then name the one cause of the error:

- "product": the cards ask for what the step says, and the product does not do it.
- "test": the step agrees with the cards, but its test calls the product in a wrong way, checks something else, or checks it in a way no product could pass.
- "step": the step asks for what no card says, or for something a card rules out.
- "environment": the machine the test ran on is wrong: a missing install, a port, a browser, a file system limit, a network, or a timeout of the machine.

Answer "product" only when you can say what the product must do that it does not. Do not change a file. You only read.

${NO_QUESTIONS}

Answer with only a JSON object: {"cause": "product" | "test" | "step" | "environment", "why": "<the evidence, in one or two sentences>"}.

## The steps

${p.steps.map((s) => `### ${s.name}\n\n${s.text}`).join('\n\n')}

## The output of ${first.name}

${output || '(nothing)'}

## The decided cards of ${first.name}

${renderCards(p.cards)}`
}

/** The JSON object in an answer: in a fence, or from its first brace to its last. */
function jsonObject(text: string): unknown {
  const fenced = extractJson(text)
  if (fenced && typeof fenced === 'object' && !Array.isArray(fenced)) return fenced
  try {
    return JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1))
  } catch {
    return undefined
  }
}

/** The cause the session named. An answer that cannot be read names no cause, and says why. */
export function parseSort(text: string): { cause?: SortCause; why: string } {
  const raw = jsonObject(text) as { cause?: unknown; why?: unknown } | undefined
  const cause = raw && typeof raw === 'object' ? raw.cause : undefined
  if (typeof cause !== 'string' || !(SORT_CAUSES as readonly string[]).includes(cause))
    return { why: 'the sort session gave no cause that could be read' }
  return { cause: cause as SortCause, why: typeof raw?.why === 'string' ? raw.why : '' }
}

/** The groups in the digest's order: product defects first, then the other causes, then the
 *  groups with no cause named. Larger groups first within one cause. */
export function sortedGroups(groups: RedGroup[]): RedGroup[] {
  const rank = (g: RedGroup) => (g.cause ? SORT_CAUSES.indexOf(g.cause) : SORT_CAUSES.length)
  return [...groups].sort((a, b) => rank(a) - rank(b) || b.steps.length - a.steps.length)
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

/** The digest's lines for the groups: each group with its cause, its error and its steps. */
export function groupLines(groups: RedGroup[]): string[] {
  if (!groups.length) return []
  const lines = [`The red steps share ${groups.length} error${groups.length === 1 ? '' : 's'}:`, '']
  for (const g of sortedGroups(groups)) {
    const cause = g.cause ? CAUSE_LABEL[g.cause] : 'no cause named'
    lines.push(`- ${cause}, ${g.steps.length} step${g.steps.length === 1 ? '' : 's'}: "${g.error}"${g.why ? ` — ${g.why}` : ''}`)
    for (const s of g.steps) lines.push(`  - red: ${s}`)
  }
  lines.push('')
  return lines
}
