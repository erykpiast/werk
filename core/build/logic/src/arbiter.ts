import type { Decision, DisputedLine } from '@werk/board'
import { decisionsSection } from './decisions.ts'
import { GRADER_TOOLS, type GradeBrief } from './grade.ts'
import type { PromptCard } from './prompt.ts'

/** The role of the arbiter agent. It only reads (#build-arbiter). */
export const ARBITER_ROLE = 'arbiter'

/** The arbiter reads files and the diff and nothing else: the same fixed list as a judge, so no ask reaches the overseer (#pipe-judge-read-only). */
export const ARBITER_TOOLS = GRADER_TOOLS

/** One question that the grader marked as needing a decision: the line it came from and the gap, which names the question and the options. */
export interface GapQuestion {
  item: string
  gap: string
}

/** One grader line in dispute: the finding as the grader holds it now, and the builder's reason that it is wrong (#build-dispute-false-finding-names-lines). */
export interface Dispute extends DisputedLine {
  finding: string
}

export interface ArbiterPromptInput {
  /** The ticket file as it stands. */
  ticket: string
  brief: GradeBrief
  /** The decisions that the builders and the arbiter recorded in this run. */
  decisions: Decision[]
}

function cardText(card: PromptCard): string[] {
  const lines = [`### #${card.id} — ${card.title}`, `why: ${card.why}`]
  if (card.body.trim() !== '') lines.push(card.body.trim())
  return lines
}

/** The ticket, the cards of its closure and the decisions of the run: what the arbiter reads before it answers. */
function context(input: ArbiterPromptInput): string[] {
  const lines = ['## The ticket', '', input.ticket.trim(), '', "## Decided cards of the ticket's dependency closure", '']
  if (input.brief.closure.length === 0) lines.push('The closure holds no card.', '')
  for (const card of input.brief.closure) lines.push(...cardText(card), '')
  lines.push(...decisionsSection(input.decisions))
  return lines
}

const tidy = (lines: string[]) => `${lines.filter((line, i, all) => !(line === '' && all[i - 1] === '')).join('\n')}\n`

/**
 * The prompt that asks the arbiter to answer the gaps that the grader marked as needing a decision (#build-arbiter). The answer is one line of JSON
 * for each question: a decision, or a block when no option can be ranked.
 */
export function gapArbiterPrompt(input: ArbiterPromptInput & { gaps: GapQuestion[]; reask?: boolean }): string {
  return tidy([
    'You are the arbiter of one build. The grader found gaps that no card answers, and each needs a decision. Answer each one now, so that the build goes on and no person has to be asked. You can only read: do not change any file.',
    '',
    ...(input.reask ? ['Your first answer left some questions without a readable answer. Answer the questions below only.', ''] : []),
    ...context(input),
    '## Questions to answer',
    '',
    ...input.gaps.map((gap) => `- ${gap.item}: ${gap.gap === '' ? 'the grader named no gap' : gap.gap}`),
    '',
    '## How to pick',
    '',
    'Pick the option that a careful engineer would recommend. An option that the gap marks as recommended wins, unless a decided card above forbids it. When no option is marked, pick by this guideline, in order: the answer that is safest when it turns out wrong (deny by default, least privilege, the smallest interface, no data deleted), then the one that is easiest to undo, and on a tie the one that changes the fewest decided cards.',
    'Block only when no option can be ranked: the answer needs a secret, an account or a resource that does not exist, or every option breaks a decided card. A block ends the build on the question, so never use it for a choice you can rank.',
    '',
    '## How to answer',
    '',
    'Write one line of JSON for each question, and no other line that starts with a brace. A decision:',
    '',
    '{"item": "card:app", "question": "<the question in one sentence>", "options": [{"label": "<option>", "why": "<what it gives, or why it loses>"}], "chosen": "<the label of the chosen option>", "rule": "<the chosen answer as a rule in one sentence>", "why": "<why it wins>", "review": "<the condition under which a person should review the choice>", "card": "<id of the cited card the rule refines>", "basis": [{"card": "<id of another card it rests on>", "reason": "<what the choice takes from it>"}]}',
    '',
    'List at least two options. If only one answer exists, list it alone and add "unchallenged": "<why no other option was weighed>". A block:',
    '',
    '{"item": "card:app", "blocked": true, "question": "<the question in one sentence>", "why": "<why no option can be ranked>", "options": ["<the first option you see>", "<another>"]}',
  ])
}

/**
 * The prompt that asks the arbiter to rule on grader lines that a builder calls wrong and the grader holds again (#build-dispute). The answer is one line of JSON
 * for each disputed line: waived or upheld, with the reason.
 */
export function disputeArbiterPrompt(input: ArbiterPromptInput & { disputes: Dispute[] }): string {
  return tidy([
    "You are the arbiter of one dispute. A builder says some grader lines are wrong, and the grader holds them again on the new diff. Rule on each line once, from the finding, the builder's reason, the ticket and the cards. You can only read: read the code and the diff with your tools, and do not change any file.",
    '',
    ...context(input),
    '## Disputed lines',
    '',
    ...input.disputes.map(
      (d) => `- ${d.item}\n  grader finding: ${d.finding === '' ? 'the grader named no gap' : d.finding}\n  builder reason: ${d.reason}`,
    ),
    '',
    '## How to rule',
    '',
    'Rule "waived" when the builder is right: the finding asks for something that the ticket and the cards do not ask, or it names a gap that the code does not have. A waived line fails the ticket no more. Rule "upheld" when the grader is right: the finding stands, and the builder must close it.',
    '',
    '## How to answer',
    '',
    'Write one line of JSON for each disputed line, and no other line that starts with a brace:',
    '',
    '{"item": "criterion-1", "ruling": "waived", "reason": "<why, in one or two sentences>"}',
  ])
}

/** One answer of the arbiter to a question that needs a decision. */
export type GapAnswer =
  | {
      kind: 'decided'
      item: string
      question: string
      options: { label: string; why: string }[]
      chosen: string
      rule: string
      why: string
      review: string
      card: string
      basis: { card: string; reason: string }[]
      unchallenged?: string
    }
  | { kind: 'blocked'; item: string; question: string; why: string; options: string[] }

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

function jsonLines(answer: string): Record<string, unknown>[] {
  const found: Record<string, unknown>[] = []
  for (const raw of answer.split(/\r?\n/)) {
    const line = raw.trim().replace(/^[-*]\s+/, '')
    if (!line.startsWith('{')) continue
    try {
      const data: unknown = JSON.parse(line)
      if (typeof data === 'object' && data !== null && !Array.isArray(data)) found.push(data as Record<string, unknown>)
    } catch {
      // A line that is not JSON is passed over.
    }
  }
  return found
}

/** Reads the arbiter's answers to the gap questions. A line with no item, or with neither a decision nor a block, is passed over. */
export function parseGapAnswers(answer: string): GapAnswer[] {
  const found: GapAnswer[] = []
  for (const data of jsonLines(answer)) {
    const item = text(data.item)
    if (item === '') continue
    if (data.blocked === true) {
      const options = Array.isArray(data.options) ? data.options.map(text).filter((o) => o !== '') : []
      found.push({ kind: 'blocked', item, question: text(data.question), why: text(data.why), options })
      continue
    }
    const options = (Array.isArray(data.options) ? data.options : [])
      .filter((o): o is Record<string, unknown> => typeof o === 'object' && o !== null)
      .map((o) => ({ label: text(o.label), why: text(o.why) }))
      .filter((o) => o.label !== '')
    const basis = (Array.isArray(data.basis) ? data.basis : [])
      .filter((b): b is Record<string, unknown> => typeof b === 'object' && b !== null)
      .map((b) => ({ card: text(b.card), reason: text(b.reason) }))
    if (options.length === 0 || text(data.chosen) === '') continue
    found.push({
      kind: 'decided',
      item,
      question: text(data.question),
      options,
      chosen: text(data.chosen),
      rule: text(data.rule),
      why: text(data.why),
      review: text(data.review),
      card: text(data.card),
      basis,
      ...(text(data.unchallenged) === '' ? {} : { unchallenged: text(data.unchallenged) }),
    })
  }
  return found
}

/** One ruling of the arbiter on a disputed line. */
export interface RulingAnswer {
  item: string
  ruling: 'waived' | 'upheld'
  reason: string
}

/** Reads the arbiter's rulings. A line with no item, no ruling of waived or upheld, or no reason is passed over. */
export function parseRulings(answer: string): RulingAnswer[] {
  const found: RulingAnswer[] = []
  for (const data of jsonLines(answer)) {
    const item = text(data.item)
    const ruling = text(data.ruling)
    const reason = text(data.reason)
    if (item === '' || reason === '' || (ruling !== 'waived' && ruling !== 'upheld')) continue
    if (!found.some((r) => r.item === item)) found.push({ item, ruling, reason })
  }
  return found
}

/** The words of a decide call that record the arbiter's decision on a ticket, in the form that the decide operation reads. */
export function decideRequestOf(answer: Extract<GapAnswer, { kind: 'decided' }>): {
  question: string
  options: string[]
  chosen: string
  rule: string
  why: string
  review: string
  cards: string[]
  basis: string[]
  unchallenged?: string
} {
  const basis = answer.basis.filter((b) => b.card !== '' && b.card !== answer.card)
  return {
    question: answer.question,
    options: answer.options.map((o) => (o.why === '' ? o.label : `${o.label} — ${o.why}`)),
    chosen: answer.chosen,
    rule: answer.rule,
    why: answer.why,
    review: answer.review,
    cards: [answer.card, ...basis.map((b) => b.card)],
    basis: basis.map((b) => `${b.card} — ${b.reason === '' ? 'the choice rests on it' : b.reason}`),
    ...(answer.unchallenged === undefined ? {} : { unchallenged: answer.unchallenged }),
  }
}

/**
 * The decision that stands when the arbiter cannot rank the options of a ticket a second time: the first option it named, recorded as the answer so that the run goes on (#build-arbiter).
 * It is undefined when the arbiter named no option, so the build ends on the question again.
 */
export function firstOptionRequest(blocked: Extract<GapAnswer, { kind: 'blocked' }>, card: string): ReturnType<typeof decideRequestOf> | undefined {
  const first = blocked.options[0]
  if (first === undefined || card === '' || blocked.question === '') return undefined
  const label = first.split(/\s[—–-]\s/)[0]?.trim() ?? first
  return {
    question: blocked.question,
    options: [label],
    chosen: label,
    rule: `${first.endsWith('.') ? first.slice(0, -1) : first}.`,
    why: `The arbiter could not rank the options twice (${blocked.why}), so the first named option stands.`,
    review: 'A person who reads the question prefers another option, or the question had an answer that the arbiter could not see',
    cards: [card],
    basis: [],
    unchallenged: 'The arbiter could not rank the options, so no option was preferred over another.',
  }
}

/** The area of a failed line: a review line names its area before the first colon, and a grader line is its own area. */
export const areaOfLine = (line: string): string => (line.startsWith('card:') || !line.includes(':') ? line : (line.split(':')[0] as string))

/** Whether the failed lines of two passes in a row share an area (#build-missing-decision). */
export function sameAreaTwice(earlier: string[], later: string[]): boolean {
  const before = new Set(earlier.map(areaOfLine))
  return later.some((line) => before.has(areaOfLine(line)))
}
