/**
 * The pure half of the judge of red held-out steps. See #val-heldout-own-leaves.
 *
 * A step red for the second time in its ticket's build, and every red step of the final run,
 * goes to the judge: an arbiter session, never the builder. A test can be wrong or unfair, and
 * a step can ask for what a card rules out. A step that leaves the gate unread can hide a real
 * fault, and a follow-up filed unread can ask a builder to work against a card.
 *
 * Pure: the judge's prompt and answer, the check of its quote, the grouping of the judged steps
 * by cause, and the last commit a step was green on.
 */
import { markChosen } from './decisions.ts'
import { extractJson } from './grade-parse.ts'
import { NO_QUESTIONS, renderCards } from './loop-prompt.ts'
import type { GraphNode } from './types.ts'

/**
 * - `product`: the cards ask for what the step says, and the product does not do it.
 * - `step`: a decided card rules out what the step asks for. It needs a quote of that card.
 * - `question`: no card settles the step, and the judge cannot rank the answers or the choice is
 *   hard to undo. The person decides.
 * - `test`: the step agrees with the cards, and its test is wrong.
 * - `environment`: the machine is wrong.
 *
 * When no card settles the step and the judge can rank the answers, it picks one itself and
 * answers `product` or `step` with a `pick`. The person reviews the pick after the run.
 */
export const VERDICTS = ['product', 'question', 'step', 'test', 'environment'] as const
export type Verdict = (typeof VERDICTS)[number]

export type Ruling = {
  verdict: Verdict
  why: string
  /** For `step`: the card that rules the step out, and its words. */
  card?: string
  quote?: string
  /** For `question`: what the person is asked, and the answers to choose from. */
  question?: string
  options?: Array<{ label: string; why: string }>
  /** For `product` or `step`: the answer the judge picked, where no card settles the step. */
  pick?: JudgePick
}

export type JudgePick = {
  question: string
  rule: string
  options: Array<{ label: string; why: string }>
  chosen: string
  chosenIndex: number
}

/** What became of a judged step. `unjudged`: the judge or the step author gave no usable answer. */
export type JudgedAction = 'product' | 'question' | 'rewritten' | 'dropped' | 'test' | 'environment' | 'unjudged'

/** What the run remembers of a judged step, by the print of the step's text. */
export type Judged = Partial<Ruling> & {
  id: string
  action: JudgedAction
  why: string
  fromRewrite?: true
  /** The follow-up ticket that a ticket's build filed for a product fault. */
  followUp?: string
  /** The test of this text of the step was written again (#val-heldout-judge-wrong-test). */
  repaired?: true
}

/** #val-heldout-judge-wrong-test: a test that the judge calls wrong is written again, once for
 *  one text of a step. `before`: what the run remembers of that text. */
export const repairDue = (before: Judged | undefined, verdict: Verdict | undefined) => verdict === 'test' && !before?.repaired
export type JudgedStore = Record<string, Judged>

export function parseJudgedStore(text: string | undefined): JudgedStore {
  try {
    const raw = JSON.parse(text ?? '{}')
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as JudgedStore) : {}
  } catch {
    return {}
  }
}

/** How much of the step's output the judge reads. The error is at its end. */
export const OUTPUT_TAIL = 12_000
/** How much of the builder's report, and of the list of commits, the judge reads. */
export const REPORT_HEAD = 6_000
export const SINCE_HEAD = 4_000

/** A quote shorter than this says nothing about what a card rules out. */
export const MIN_QUOTE = 20

/** The cards a judge may rest on: decided, and accepted into the map. */
export const isDecidedCard = (n: GraphNode) => n.kind === 'card' && !n.proposed && n.status === 'decided'

/** One card as a file of the folder the judge reads the map from. */
export const cardFile = (n: GraphNode) => ({ name: `${n.id}.md`, text: `${renderCards([n])}\n` })

const flat = (s: string) => s.replace(/[`*]/g, '').replace(/\s+/g, ' ').trim()

/** Whether `quote` is in the card's title, why or body, word for word. Line breaks, markdown
 *  marks and quotation marks around the quote do not count. */
export function quoteIn(card: Pick<GraphNode, 'title' | 'why' | 'body'>, quote: string): boolean {
  const q = flat(quote).replace(/^["“'']+|["”'']+$/g, '')
  return q.length >= MIN_QUOTE && [card.title, card.why ?? '', card.body ?? ''].some((t) => flat(t).includes(q))
}

export type JudgeBrief = {
  name: string
  text: string
  /** What the run saw of the step's test: its verdict's detail and its whole output. */
  output: string
  /** The decided cards of the step's ticket. */
  cards: GraphNode[]
  /** The folder that holds every decided card as a file, where the judge reads any other card. */
  cardsDir: string
  /** The report of the builder that built the ticket. */
  report?: string
  /** For a step that was green before: the commits since then. */
  since?: string
  /** The rules that agents of this run decided, which no card gives yet. */
  decisions?: string[]
}

export function judgePrompt(p: JudgeBrief): string {
  const output = p.output.length > OUTPUT_TAIL ? `…${p.output.slice(-OUTPUT_TAIL)}` : p.output
  return `You are the arbiter of a build pipeline that runs with no person present. A held-out step is red, and you judge why. A held-out step is a Given/When/Then user path that a test checks on the product. The builder of the code never sees the test. You did not write the step, the test or the code. You may read this folder; you may not change it.

Read the step against the decided cards first, then the output, then the code. Then name one verdict:

- "product": the cards ask for what the step says, and the product does not do it. Answer it only when you can say what the product must do that it does not.
- "step": a decided card rules out what the step asks for. Give the card's id in "card", and in "quote" the words of that card that rule it out, copied word for word, at least ${MIN_QUOTE} characters. A program looks for the quote in the card. A step that no card rules out is not "step".
- "question": no card settles the step, and you cannot rank the answers, or the choice is hard to undo: it touches data, money, security or anything public. Put the question in "question" as one sentence, and two or more answers in "options".
- "test": the step agrees with the cards, but its test calls the product in a wrong way, checks something else, or checks it in a way no product could pass.
- "environment": the machine the test ran on is wrong: a missing install, a port, a browser, a limit, a network, or a timeout of the machine.

When no decided card settles what the step asks, or two cards disagree about it, and you can rank the answers, do not ask: decide it yourself. The person reviews your decision after the run. Name "product" when the product must change to fit your decision, or "step" when the step must change, and put the decision in "pick". Such a verdict needs no card and no quote. To follow a rule already decided in this run, give that rule in "pick" word for word. Leave "pick" out when a card settles the step.

Do not copy test code into any field: the builder may read your answer.

${NO_QUESTIONS}

## The step: ${p.name}

${p.text}

## What its test printed

${output || '(nothing)'}

## The builder's report

${p.report ? p.report.slice(0, REPORT_HEAD) : '(none)'}
${p.since ? `\n## The step was green before. The commits since then\n\n${p.since.slice(0, SINCE_HEAD)}\n` : ''}
## The decided cards of the step's ticket

${renderCards(p.cards)}
${p.decisions?.length ? `\n## Decided in this run, on no card yet\n\n${p.decisions.map((d) => `- ${d}`).join('\n')}\n` : ''}
Another decided card may rule on the step too. Each decided card of the map is one file, \`<id>.md\`, in ${p.cardsDir}. To find one, search that folder with Grep for the words of the step. Read cards there only: a copy of the map in the code tree can be old.

Answer with only a JSON object:

{"verdict": "product" | "step" | "question" | "test" | "environment", "why": "<the evidence, in one or two sentences>", "card": "<card id, for step>", "quote": "<the card's words, for step>", "question": "<for question>", "options": [{"label": "<answer>", "why": "<what it gives>"}], "pick": {"question": "<what was open>", "rule": "<your decision, as a rule in one sentence>", "options": [{"label": "<answer>", "why": "<what it gives, or why it loses>"}], "chosen": "<the label of your answer>"}}`
}

/** The JSON object in an answer: in a fence, or from its first brace to its last. */
function jsonObject(text: string): Record<string, unknown> | undefined {
  const fenced = extractJson(text)
  if (fenced && typeof fenced === 'object' && !Array.isArray(fenced)) return fenced as Record<string, unknown>
  try {
    return JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1))
  } catch {
    return undefined
  }
}

const str = (x: unknown) => (typeof x === 'string' ? x.trim() : '')

const optionsOf = (x: unknown) =>
  (Array.isArray(x) ? x : [])
    .map((o) => ({ label: str((o as { label?: unknown })?.label), why: str((o as { why?: unknown })?.why) }))
    .filter((o) => o.label)

/** The judge's own decision in an answer; undefined when the answer holds none, or an empty one. */
function pickOf(x: unknown): JudgePick | { refused: string } | undefined {
  const raw = (x ?? {}) as Record<string, unknown>
  const [question, rule, chosen] = [str(raw.question), str(raw.rule), str(raw.chosen)]
  if (!question && !rule && !chosen) return undefined
  const options = optionsOf(raw.options)
  if (!question || !rule || !chosen || options.length < 2)
    return { refused: '"pick" needs a question, a rule, two options and a chosen one' }
  return { question, rule, ...markChosen(options, chosen) }
}

/** The judge's ruling, or why it does not stand. `cardOf` gives a decided card of the map. */
export function parseRuling(text: string, cardOf: (id: string) => GraphNode | undefined): Ruling | { refused: string; why: string } {
  const raw = jsonObject(text)
  const verdict = raw && (VERDICTS as readonly string[]).includes(str(raw.verdict)) ? (str(raw.verdict) as Verdict) : undefined
  if (!raw || !verdict) return { refused: 'the answer named no verdict', why: '' }
  const why = str(raw.why)
  const pick = verdict === 'question' ? undefined : pickOf(raw.pick)
  if (pick) {
    if ('refused' in pick) return { refused: pick.refused, why }
    if (verdict !== 'product' && verdict !== 'step') return { refused: '"pick" goes with "product" or "step" only', why }
    return { verdict, why, pick }
  }
  if (verdict === 'step') {
    const id = str(raw.card).replace(/^#/, '')
    const card = id ? cardOf(id) : undefined
    const quote = str(raw.quote)
    if (!card) return { refused: `"step" names no decided card${id ? `: #${id} is none` : ''}`, why }
    if (!quoteIn(card, quote)) return { refused: `the quote is not in #${id}`, why }
    return { verdict, why, card: id, quote }
  }
  if (verdict === 'question') {
    const question = str(raw.question)
    if (!question) return { refused: '"question" gives no question', why }
    return { verdict, why, question, options: optionsOf(raw.options) }
  }
  return { verdict, why }
}

/** A judged red step, for the grouping: `verdict` is unset when the judge gave none. */
export type JudgedStep = { id: string; name: string; verdict?: Verdict; why: string }

export function groupPrompt(steps: JudgedStep[]): string {
  return `You are the arbiter of a build pipeline. A judge read each red step below on its own. Group the steps by cause: two steps have one cause when one change removes both. A shared error message is not a shared cause.

${NO_QUESTIONS}

${steps.map((s) => `### ${s.id} (${s.verdict})\n\n${s.name}\n\n${s.why || '(no reason given)'}`).join('\n\n')}

Answer with only a JSON array, one object per group, each step id in one group: [{"cause": "<the cause in one sentence>", "steps": ["<step id>"]}]`
}

export type Cause = { cause: string; steps: string[] }

/** The groups an answer names. A step counts once, in the first group that names it. */
export function parseCauses(text: string, ids: string[]): Cause[] {
  const raw = extractJson(text)
  if (!Array.isArray(raw)) return []
  const left = new Set(ids)
  return raw.flatMap((g) => {
    const cause = str(g?.cause)
    const steps = (Array.isArray(g?.steps) ? g.steps : []).filter((id: unknown): id is string => typeof id === 'string' && left.delete(id))
    return cause && steps.length ? [{ cause, steps }] : []
  })
}

/** One earlier green result of a step: when, and on which commit. */
export type Green = { at: string; commit: string }

/** The commit of the latest green result of a step, from the pass records of its ticket and the
 *  earlier final runs. */
export function lastGreen(greens: Green[]): string | undefined {
  return [...greens].sort((a, b) => a.at.localeCompare(b.at)).at(-1)?.commit
}
