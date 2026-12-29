/**
 * The arbiter: one read-only agent that answers a question no decided card answers, so the
 * run goes on without a person. See #build-arbiter.
 *
 * Runs stopped for hours on questions a person would answer with the obvious default. A
 * question that truly needs a person is a sign the map or the prototypes were incomplete; it
 * is rare, and the arbiter says so only when it cannot rank any option. Every other question
 * gets the answer a careful engineer would recommend, recorded as a decision the person
 * reviews after the run (#build-agent-decisions).
 */
import type { Session } from './build.ts'
import { extractJson } from './grade-parse.ts'
import { JUDGE_TOOLS } from './grade.ts'
import { renderCards } from './loop-prompt.ts'
import { markChosen } from './decisions.ts'
import type { AgentDecision, DecisionSource } from './decisions.ts'
import type { ParsedTicket } from './ticket.ts'
import type { GraphNode } from './types.ts'

export type Ruling = Pick<
  AgentDecision,
  'question' | 'rule' | 'title' | 'options' | 'chosen' | 'chosenIndex' | 'reason' | 'review' | 'cards'
> & { blocking?: true }

export function arbiterPrompt(o: {
  question: string
  source: DecisionSource
  ticket: ParsedTicket
  cards: GraphNode[]
  made: AgentDecision[]
  options?: Array<{ label: string; why: string }>
}): string {
  const from: Record<DecisionSource, string> = {
    builder: 'The builder raised it.',
    grader: 'The grader raised it: it says no code can close this gap until someone decides.',
    dispute: 'The builder and the grader disagree, and the code did not change between them.',
    review: 'A reviewer raised it.',
    heldout: 'A held-out step and a decided card disagree.',
  }
  return `You are the arbiter of a build pipeline that runs with no person present. A question came up that no decided card answers. Answer it, so the build goes on. You may read the checkout; you may not change it.

The person reviews every answer after the run and reworks only the ones they disagree with. A wrong answer costs one rework. A question left open costs the whole run. So answer.

How to choose:
1. Pick the option a careful engineer would recommend. When an option is marked recommended, or is the common practice, pick it unless a decided card forbids it.
2. Between equals, prefer the option that is safest when it turns out wrong, the easiest to undo, the smallest change, and the closest to what the code already does.
3. Stay consistent with the decisions already made in this run, listed below.
4. You may add an option the question did not name.
5. Set "blocking": true only when no option can be ranked at all: the work needs a secret, an account or a resource that does not exist, or every option breaks a decided card. A question of naming, wording, layout, error handling, scope or taste is never blocking.

## The question

${o.question}

${from[o.source]}
${o.options?.length ? `\nOptions named so far:\n${o.options.map((x) => `- ${x.label}: ${x.why}`).join('\n')}\n` : ''}
## The ticket: ${o.ticket.title}

${o.ticket.whatToBuild}

Acceptance criteria:
${o.ticket.acceptance.map((a) => `- ${a}`).join('\n') || '(none)'}

## Decided cards the ticket rests on

${renderCards(o.cards) || '(none)'}

## Decisions already made in this run

${o.made.map((d) => `- ${d.rule} — ${d.reason}`).join('\n') || '(none)'}

Answer with only a JSON object:

{"title": "<the choice in about 12 words, a plain sentence with a subject and a verb>", "rule": "<the answer, as a rule in one sentence>","options": [{"label": "<option>", "why": "<what it gives, or why it loses>"}], "chosen": "<the label of the chosen option, exactly as in options>", "reason": "<why it wins, in one or two sentences>", "review": "<the condition under which a person should review this answer: what they would see, try or learn that shows it was wrong>", "cards": ["<id of the decided card the rule refines, then any other card it rests on>"], "blocking": false}`
}

/** The ruling in the arbiter's answer, or why it cannot be read. */
export function parseRuling(text: string, question: string): Ruling | string {
  const raw = extractObject(text)
  if (!raw || typeof raw !== 'object') return 'the arbiter did not answer with a JSON object'
  const r = raw as Record<string, unknown>
  const given = Array.isArray(r.options)
    ? r.options
        .filter((x): x is { label: string; why: string } => typeof x?.label === 'string')
        .map((x) => ({ label: x.label, why: typeof x.why === 'string' ? x.why : '' }))
    : []
  const named = typeof r.chosen === 'string' ? r.chosen : given[0]?.label
  if (typeof r.rule !== 'string' || !r.rule.trim() || !named) return 'the arbiter gave no rule or no chosen option'
  // The chosen option is marked by its place, so it never shows among the rejected ones.
  const { options, chosen, chosenIndex } = markChosen(given, named)
  const review = typeof r.review === 'string' && r.review.trim() ? r.review.trim() : undefined
  const title = typeof r.title === 'string' && r.title.trim() ? r.title.trim() : undefined
  return {
    question,
    rule: r.rule.trim(),
    ...(title ? { title } : {}),
    options,
    chosen,
    chosenIndex,
    reason: typeof r.reason === 'string' ? r.reason : '',
    ...(review ? { review } : {}),
    cards: Array.isArray(r.cards) ? r.cards.filter((c): c is string => typeof c === 'string').map((c) => c.replace(/^#/, '')) : [],
    ...(r.blocking === true ? { blocking: true as const } : {}),
  }
}

function extractObject(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*\n([\s\S]*?)```/)
  for (const c of [fenced?.[1], text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)]) {
    if (!c?.trim()) continue
    try {
      return JSON.parse(c)
    } catch {
      // The next form.
    }
  }
  return extractJson(text)
}

/** One arbiter session, and one more when it fails or its answer is refused. `parse` gives the
 *  answer, or why it is refused; `again` is the prompt of the second try. Undefined when neither
 *  try gave an answer. */
export async function askArbiter<T>(
  session: Session,
  name: string,
  prompt: string,
  parse: (text: string) => { answer: T } | { refused: string },
  again: (refused: string) => string = () => prompt,
): Promise<T | undefined> {
  let refused = ''
  for (const n of [1, 2]) {
    const text = n === 1 || !refused ? prompt : again(refused)
    const out = await session(n === 1 ? name : `${name}-again`, text, JUDGE_TOOLS, { role: 'arbiter', onlyTools: true })
    if (out.stopped) break
    if (out.error) continue
    const r = parse(out.result ?? '')
    if ('answer' in r) return r.answer
    refused = r.refused
  }
  return undefined
}

/** Ask the arbiter. A session that fails, or an answer that cannot be read, is asked once more;
 *  after that the question gets the first named option, so the run never waits on the arbiter
 *  itself. */
export async function arbitrate(
  session: Session,
  name: string,
  o: Parameters<typeof arbiterPrompt>[0],
): Promise<Ruling & { fallback?: true }> {
  const r = await askArbiter(session, name, arbiterPrompt(o), (text) => {
    const x = parseRuling(text, o.question)
    return typeof x === 'string' ? { refused: x } : { answer: x }
  })
  if (r) return { ...r, cards: r.cards.length ? r.cards : o.cards.slice(0, 1).map((c) => c.id) }
  const first = o.options?.[0] ?? { label: 'Build the plainest reading of the ticket', why: 'the arbiter gave no readable answer' }
  return {
    question: o.question,
    rule: first.label,
    options: o.options?.length ? o.options : [first],
    chosen: first.label,
    chosenIndex: 0,
    reason: 'The arbiter gave no readable answer, so the first named option stands.',
    cards: o.cards.slice(0, 1).map((c) => c.id),
    fallback: true,
  }
}
