/** The role of the agent that reworks the cards a run proposed, before G2 opens (#build-run-review). */
export const RUN_REVIEW_ROLE = 'run-review'

/** The session tag of the run's review. An accept that carries it ends the review (#build-run-review). */
export const reviewTag = (run: string): string => `${run}.${RUN_REVIEW_ROLE}`

/** A card the run proposed, as the review is told of it. */
export interface ReviewCard {
  id: string
  title: string
  why: string
  /** The card it refines, when it is a card of the run's decisions. */
  parent: string
}

export interface ReviewPromptInput {
  run: string
  subtree: string
  cards: ReviewCard[]
}

/** One line of the review's report: a proposed card, the group it belongs to, one sentence about it, and what the review did to it. */
export interface ReviewEntry {
  group: string
  card: string
  sentence: string
  change: string
}

/** What the program read from the review's report, and from the log: the groups for the digest, and the facts of the review's own writes. */
export interface ReviewDigest {
  entries: ReviewEntry[]
  /** The ids the review discarded, proposed and proposed an amend of, read from the log by its session tag. */
  discarded: string[]
  proposed: string[]
  amended: string[]
  /** An accept that carried the review's tag ended it, and its report is dropped. */
  dropped: boolean
}

const ADVICE = 'The person judges the finished proposals at G2, not the raw ones.'

/** The words that start the run-review agent. The agent works on the real map: its calls are the writes it names. */
export function runReviewPrompt(input: ReviewPromptInput): string {
  const lines = [
    `You are the review of run ${input.run} over #${input.subtree}. The run ended, and G2 opens when you finish. ${ADVICE}`,
    '',
    'You run headless. You may not ask a question, and you may not use AskUserQuestion.',
    'You accept nothing: never run `werk accept`. An accept that carries your session tag ends your review and drops your result.',
    '',
    '## The cards the run proposed',
    '',
    ...(input.cards.length === 0
      ? ['The run proposed no card.']
      : input.cards.map((c) => `- #${c.id} — ${c.title}${c.parent === '' ? '' : ` (refines #${c.parent})`}\n  why: ${c.why}`)),
    '',
    '## What to do for each card',
    '',
    '1. Search the whole map for the terms of its rule: `werk search "<term>"`, then `werk show <id>` for every match. Look for a duplicate and for a contradiction.',
    '2. Decide whether the rule belongs only to the planned subtree or is general, and so which card it should refine.',
    '3. A card that is right as it stands stays. Say so in the report.',
    '4. A card that repeats another, sits under the wrong parent, or lacks a depends_on link needs rework. A proposed card is frozen, so discard it with `werk discard <id>` and propose the reworked card in the same way the run did: `werk add` with the whole card, `werk link` for each depends_on with its reason, `werk add --kind option` and `werk link ... --type alternative_to` for each rejected option, `werk kill` for its review condition, then `werk status <id> decided`.',
    '5. A card that contradicts a decided card of the map does not stand. Propose an amend of the decided card with `werk propose <id>`, and say which card it contradicts.',
    '',
    '## How to answer',
    '',
    'When every card is done, write one line of JSON for each card that you kept, merged, moved, discarded or proposed, and no other line that starts with a brace:',
    '',
    '{"group": "<a theme that groups cards>", "card": "<card id>", "sentence": "<one sentence about the card>", "change": "<kept, merged into #x, moved under #y, discarded, or proposed>"}',
    '',
  ]
  return `${lines.join('\n')}\n`
}

/** Reads the lines of a review's report. A line that is anything else, or that lacks a card, a group or a sentence, is passed over. */
export function parseReviewReport(answer: string): ReviewEntry[] {
  const found: ReviewEntry[] = []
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
    const { group, card, sentence, change } = data as Record<string, unknown>
    if (typeof group !== 'string' || typeof card !== 'string' || typeof sentence !== 'string') continue
    if (group.trim() === '' || card.trim() === '' || sentence.trim() === '') continue
    found.push({
      group: group.trim(),
      card: card.trim().replace(/^#/, ''),
      sentence: sentence.trim(),
      change: typeof change === 'string' ? change.trim() : '',
    })
  }
  return found
}

const ids = (list: string[]) => list.map((id) => `#${id}`).join(', ')

/** The digest lines of the review: the cards in thematic groups, one sentence each with what was merged, moved or discarded, then the review's own writes. */
export function reviewLines(review: ReviewDigest): string[] {
  const lines: string[] = []
  if (review.dropped) {
    lines.push('The review was ended by an accept that carried its session tag. Its result is dropped.')
  } else {
    const groups = new Map<string, ReviewEntry[]>()
    for (const entry of review.entries) groups.set(entry.group, [...(groups.get(entry.group) ?? []), entry])
    for (const [group, entries] of groups) {
      lines.push(`### ${group}`)
      for (const entry of entries) lines.push(`- #${entry.card}: ${entry.sentence}${entry.change === '' ? '' : ` (${entry.change})`}`)
    }
  }
  const facts = [
    review.discarded.length > 0 ? `discarded ${ids(review.discarded)}` : '',
    review.proposed.length > 0 ? `proposed ${ids(review.proposed)}` : '',
    review.amended.length > 0 ? `proposed an amend of ${ids(review.amended)}` : '',
  ].filter((part) => part !== '')
  if (facts.length > 0) lines.push(`The review ${facts.join('; ')}.`)
  return lines
}
