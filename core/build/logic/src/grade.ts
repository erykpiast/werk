import type { Decision, Grade, GradeLine } from '@werk/board'
import { decisionsSection } from './decisions.ts'
import { failureText } from './failure.ts'
import type { PromptCard } from './prompt.ts'

/** The only calls a grader may make: read a file, search the text of files, find files by name, and git's diff, log and show (#pipe-judge-read-only). */
export const GRADER_TOOLS = ['Read', 'Grep', 'Glob', 'Bash(git diff:*)', 'Bash(git log:*)', 'Bash(git show:*)']

/** The extra line of a first answer that checks the obligation record against the diff. It is advice for the digest and fails no pass (#build-card-obligation). */
export const RECORD_ITEM = 'record'

/** A score of 3 or more passes (#pipe-grader). */
export const PASS_SCORE = 3

/** The longest diff that goes into the grader's prompt. The grader reads the rest with git. */
export const DIFF_LIMIT = 60000

/** What the grader judges a diff against: the ticket's own words and the decided cards its dependency closure holds. */
export interface GradeBrief {
  whatToBuild: string
  criteria: string[]
  stories: string[]
  closure: PromptCard[]
}

/** One item the grader must give a verdict on: an acceptance criterion, a card of the closure, or the scope. */
export interface GradeItem {
  id: string
  kind: 'criterion' | 'card' | 'scope'
  /** What the item asks, in the words the prompt shows. */
  text: string
}

export function gradeItems(brief: GradeBrief): GradeItem[] {
  return [
    ...brief.criteria.map((text, i): GradeItem => ({ id: `criterion-${i + 1}`, kind: 'criterion', text })),
    ...brief.closure.map((card): GradeItem => ({ id: `card:${card.id}`, kind: 'card', text: card.title })),
    { id: 'scope', kind: 'scope', text: 'the diff builds no behaviour that the criteria, the stories and What to build all leave out' },
  ]
}

/** One verdict as the grader wrote it. */
export interface Verdict {
  item: string
  score: number
  gap: string
  decision: boolean
  regression: boolean
}

/** Reads the verdicts of an answer: one JSON object on a line, with an item, a score from 1 to 5 and a gap. A line that is anything else is passed over. */
export function parseVerdicts(answer: string): Verdict[] {
  const found: Verdict[] = []
  for (const raw of answer.split(/\r?\n/)) {
    const text = raw.trim().replace(/^[-*]\s+/, '')
    if (!text.startsWith('{')) continue
    let data: unknown
    try {
      data = JSON.parse(text)
    } catch {
      continue
    }
    if (typeof data !== 'object' || data === null) continue
    const { item, score, gap, decision, regression } = data as Record<string, unknown>
    if (typeof item !== 'string' || item.trim() === '' || typeof score !== 'number' || !Number.isInteger(score) || score < 1 || score > 5) continue
    found.push({
      item: item.trim(),
      score,
      gap: typeof gap === 'string' ? gap.trim() : '',
      decision: decision === true,
      regression: regression === true,
    })
  }
  return found
}

const lineText = (line: GradeLine) => `- ${line.item}: score ${line.score}${line.gap === '' ? '' : `, gap: ${line.gap}`}`

function earlierText(earlier: Grade, items: GradeItem[]): string[] {
  const known = new Set(items.map((item) => item.id))
  const lines = earlier.lines.filter((line) => known.has(line.item))
  const failed = lines.filter((line) => !line.passed)
  const passed = lines.filter((line) => line.passed)
  return [
    '## The earlier grade',
    '',
    'This ticket was graded before. This grade checks those lines and nothing else that is new:',
    '',
    '- A line that failed fails again only while its gap is still open in the diff. Say in its gap what is still open. A closed gap scores 3 or more.',
    '- A line that passed fails only for a regression: something that worked at the earlier grade and that a later change broke. Score it under 3 and set "regression" to true. A small detail that the earlier grade could have named does not fail it.',
    '- A line that the earlier grade does not hold is judged as at a first grade.',
    '',
    'Lines that failed:',
    ...(failed.length > 0 ? failed.map(lineText) : ['- none']),
    '',
    'Lines that passed:',
    ...(passed.length > 0 ? passed.map(lineText) : ['- none']),
    '',
  ]
}

export interface GraderPromptInput {
  brief: GradeBrief
  diff: string
  /** The items to judge. The first answer takes every item; a re-ask takes the ones that the answer left out. */
  items: GradeItem[]
  /** The grade that this one checks, or none for a fresh reading. */
  earlier?: Grade
  /** True when an earlier answer of this grade left out the items. */
  reask?: boolean
  /** The decisions that the builders of the run recorded. The grader holds the diff to each as if it were a decided card (#build-agent-decisions). */
  decisions?: Decision[]
  /** The card obligation of this build, which the grader checks against the diff. Absent when the build has none. */
  obligation?: { status: 'open' | 'decided' | 'followed'; followed: string[] }
}

function recordLines(obligation: NonNullable<GraderPromptInput['obligation']>): string[] {
  const state =
    obligation.status === 'followed'
      ? `The builders recorded no new decision and named these cards as the ones they followed: ${obligation.followed.map((id) => `#${id}`).join(', ')}.`
      : obligation.status === 'decided'
        ? 'The builders recorded the decisions listed above for the choices that no card gives.'
        : 'The builders recorded nothing for this build yet.'
  return [
    '## The obligation record',
    '',
    state,
    `Beside the items below, judge one more line, "${RECORD_ITEM}": name each choice in the diff that no cited card, no card the builders followed and no decision above gives. Put all of them in the gap of that one line. A name, a path, a setting or the inside of one helper is not a choice. Score it 3 or more when there is none. This line is advice for the person and fails no pass.`,
    '',
  ]
}

function cardText(card: PromptCard): string[] {
  const lines = [`### #${card.id} — ${card.title}`, `why: ${card.why}`]
  if (card.body.trim() !== '') lines.push(card.body.trim())
  return lines
}

/**
 * The prompt of a grader: the diff, the ticket's What to build, criteria and stories, and every decided card of the closure. It asks for one
 * line of JSON for each item, and it never asks for a part of a card that the diff does not build yet (#pipe-grader, #build-judge-scope-text).
 */
export function graderPrompt(input: GraderPromptInput): string {
  const { brief, diff, items } = input
  const lines = [
    'You are the grader of one build pass. Judge the diff against the ticket and the decided cards below. Do not change any file: you can only read.',
    '',
  ]
  if (input.reask)
    lines.push('Your first answer left out some items. Answer for the items listed under "Items to judge" only, one line each, and nothing else.', '')
  lines.push(
    '## The diff against the main line',
    '',
    diff.trim() === '' ? 'The diff is empty.' : diff.trim(),
    '',
    '## What to build',
    '',
    brief.whatToBuild === '' ? 'The ticket has no description.' : brief.whatToBuild,
    '',
    '## Acceptance criteria',
    '',
    ...(brief.criteria.length > 0 ? brief.criteria.map((c, i) => `${i + 1}. ${c}`) : ['The ticket has no criteria.']),
    '',
    '## User stories it delivers',
    '',
    ...(brief.stories.length > 0 ? brief.stories : ['The ticket delivers no story.']),
    '',
    "## Decided cards of the ticket's dependency closure",
    '',
  )
  if (brief.closure.length === 0) lines.push('The closure holds no card.')
  for (const card of brief.closure) lines.push(...cardText(card), '')
  lines.push(...decisionsSection(input.decisions ?? []))
  if (input.earlier) lines.push(...earlierText(input.earlier, items))
  if (input.obligation && !input.reask) lines.push(...recordLines(input.obligation))
  lines.push(
    '## Items to judge',
    '',
    ...items.map((item) => {
      if (item.kind === 'criterion') return `- ${item.id}: the diff meets this criterion: ${item.text}`
      if (item.kind === 'card')
        return `- ${item.id}: the diff does nothing that card #${item.id.slice(5)} forbids and does nothing differently from it. A part of the card that the diff does not build yet passes.`
      return '- scope: the diff builds no behaviour that no criterion, no story and no part of What to build asks for. Fail only a behaviour that all three leave out, and name each one.'
    }),
    '',
    '## How to answer',
    '',
    'Read the files you need with your read tools. Then write one line of JSON for each item above, and no other line that starts with a brace:',
    '',
    '{"item": "criterion-1", "score": 4, "gap": "", "decision": false, "regression": false}',
    '',
    'The score is from 1 to 5, and 3 passes. A score under 3 needs a gap: the unmet criterion, the contradiction or the out-of-scope behaviour, with the file, line or test that shows it.',
    'Set "decision" to true when the gap can only be closed by a decision that no card makes. Then write in the gap the question and the options you see, and mark the one you recommend with the word "recommended". An arbiter answers it before the next pass. Set "regression" to true only as the earlier grade says.',
    input.earlier ? '' : 'This is a first grade: name every gap you find, so that the builder can close them all in one pass.',
  )
  return `${lines.filter((line, i, all) => !(line === '' && all[i - 1] === '')).join('\n')}\n`
}

export interface Settled {
  /** This pass's own grade: a line for each item that got a verdict, and the items it left out. */
  grade: Grade
  /** The ticket's ledger after this grade: this grade's lines, and the earlier lines of the items it left out. The next grade starts from it. */
  ledger: Grade
}

/**
 * Turns the answers of a grade into lines. A low score fails a line at a first grade, and at a later grade only when the line failed before or the grader
 * flags a regression; an item with no verdict is left out (#pipe-grader-converge, #build-judge-reask). A waived line is forgiven the same way (#build-dispute).
 */
export function settleGrade(input: {
  pass: number
  items: GradeItem[]
  verdicts: Verdict[]
  earlier?: Grade
  /** The lines that the arbiter waived: a low score on one fails the ticket no more unless the grader marks a regression (#build-dispute). */
  waived?: ReadonlySet<string>
}): Settled {
  const before = new Map((input.earlier?.lines ?? []).map((line) => [line.item, line]))
  const answered = new Map<string, Verdict>()
  for (const verdict of input.verdicts) answered.set(verdict.item, verdict)
  const lines: GradeLine[] = []
  const missing: string[] = []
  for (const item of input.items) {
    const verdict = answered.get(item.id)
    if (!verdict) {
      missing.push(item.id)
      continue
    }
    const low = verdict.score < PASS_SCORE
    const prior = before.get(item.id)
    // A line that passed before fails only for a regression, so a low score without the flag is not held against the ticket.
    const forgiven = low && (prior?.passed === true || input.waived?.has(item.id) === true) && !verdict.regression
    lines.push({
      item: item.id,
      score: verdict.score,
      gap: verdict.gap,
      decision: verdict.decision,
      regression: verdict.regression,
      passed: !low || forgiven,
    })
  }
  const grade: Grade = { pass: input.pass, lines, missing }
  const own = new Set(lines.map((line) => line.item))
  const carried = (input.earlier?.lines ?? []).filter((line) => !own.has(line.item) && input.items.some((item) => item.id === line.item))
  return { grade, ledger: { pass: input.pass, lines: [...lines, ...carried], missing } }
}

/**
 * The small gaps of a red grade (#build-grade-defer): a failed line on a decided card that the diff builds, one point under a pass, that no person must settle.
 * It is undefined when the grade holds no failed line or any failed line is not small: an unmet criterion, the scope line, a card the ticket does not cite,
 * a plain contradiction (a score under that one point), a gap that needs a decision, or a line with no gap to quote.
 */
export function smallGaps(grade: Grade, built: ReadonlySet<string>): { item: string; gap: string }[] | undefined {
  const failed = grade.lines.filter((line) => !line.passed)
  if (failed.length === 0) return undefined
  const small = (line: GradeLine) =>
    line.item.startsWith('card:') && built.has(line.item.slice(5)) && line.score === PASS_SCORE - 1 && !line.decision && line.gap !== ''
  if (!failed.every(small)) return undefined
  return failed.map((line) => ({ item: line.item, gap: line.gap }))
}

export type GradeFailure = { failure: string; class: 'judge' | 'person-gap'; lines: string[] }

/** What a red grade tells the next pass: each failed line with its gap. It is undefined when every line passed. */
export function gradeFailure(grade: Grade, items: GradeItem[]): GradeFailure | undefined {
  const failed = grade.lines.filter((line) => !line.passed)
  if (failed.length === 0) return undefined
  const text = new Map(items.map((item) => [item.id, item.text]))
  const body = failed.map((line) => {
    const what = line.item === 'scope' ? '' : ` (${text.get(line.item) ?? ''})`
    return `- ${line.item}${what}: score ${line.score}${line.regression ? ', a regression' : ''}${line.decision ? ', needs a decision' : ''}. Gap: ${line.gap === '' ? 'the grader named none' : line.gap}`
  })
  return {
    failure: failureText('the grader', `a score under ${PASS_SCORE} fails a line. These lines failed:\n${body.join('\n')}`),
    class: failed.every((line) => line.decision) ? 'person-gap' : 'judge',
    lines: failed.map((line) => line.item),
  }
}
