import { looksLikePath } from '@werk/tickets'

export interface FollowUpInput {
  /** The ticket whose merge had red checks. */
  ticket: string
  title: string
  /** The cards the merged ticket cites: the follow-up cites the same ones. */
  cites: string[]
  touches: string[]
  /** Each red check with the end of its output. */
  checks: { name: string; tail: string }[]
}

const TAIL_LIMIT = 600

/** A tail with each word that reads as a file path replaced, because a ticket names no file path (#plan-ticket-checks). */
export function scrubPaths(text: string): string {
  return text
    .split('\n')
    .map((line) => line.replace(/\S+/g, (word) => (looksLikePath(word) ? '<path>' : word)))
    .join('\n')
}

/**
 * Text with each word that reads as a file path cut to its bare file name, and a line number after it dropped. With `keepExtension` false the extension goes too,
 * for a name that would still read as a path (#build-grade-defer).
 */
export function cutPaths(text: string, keepExtension = true): string {
  return text.replace(/\S+/g, (word) => {
    if (!looksLikePath(word)) return word
    const token = word.replace(/^[`'"([]+|[`'",.;:)\]]+$/g, '')
    const last = token.split('/').filter(Boolean).at(-1) ?? ''
    const name = last.replace(/(:\d+)+$/, '')
    return word.replace(token, keepExtension ? name : name.replace(/\.[A-Za-z0-9]{1,5}$/, ''))
  })
}

/** One small grader gap: the grade line's item and the gap as the grader wrote it. */
export interface QuotedGap {
  item: string
  gap: string
}

export interface GapFollowUpInput {
  /** The ticket that merged with the gaps, and its title. */
  ticket: string
  title: string
  /** The number of the merged ticket: the follow-up waits for it. */
  number: number
  touches: string[]
  /** The checks of the merged ticket: they decide the follow-up too. */
  checks: string[]
  gaps: QuotedGap[]
  keepExtension?: boolean
}

const GAP_LIMIT = 700

/** The card a gap's item names, or undefined for an item that is no card. */
export const gapCard = (item: string): string | undefined => (item.startsWith('card:') ? item.slice(5) : undefined)

/** The ticket file that the small gaps of a merged ticket file: it cites the cards of the gaps, quotes each gap and waits on the merged ticket (#build-grade-defer). */
export function gapFollowUpTicket(input: GapFollowUpInput): string {
  const cards = [...new Set(input.gaps.map((gap) => gapCard(gap.item)).filter((card): card is string => card !== undefined))]
  const quote = (gap: QuotedGap) => cutPaths(gap.gap.replace(/\s+/g, ' ').trim(), input.keepExtension ?? true).slice(0, GAP_LIMIT)
  return [
    `title: Close the small grader gaps left by ${input.ticket}`,
    `cites: ${cards.join(', ')}`,
    `blocked_by: ${input.number}`,
    'stories:',
    `touches: ${input.touches.join(', ')}`,
    '',
    '## What to build',
    '',
    `${input.ticket} (${input.title}) merged on its last counted pass with small gaps that the grader named. Close each gap below, and break no other behaviour.`,
    '',
    ...input.gaps.map((gap) => `- #${gapCard(gap.item) ?? gap.item}: ${quote(gap)}`),
    '',
    '## Acceptance criteria',
    '',
    ...cards.map((card) => `- [ ] The gap that the grader named for #${card} is closed.`),
    '',
    '## Checks',
    '',
    ...input.checks.map((name) => `- \`make ${name}\``),
    '',
  ].join('\n')
}

/** The ticket file that a red check at a merge files: it names each red check with the tail of its output, and the red checks are its own checks (#build-merge-red). */
export function followUpTicket(input: FollowUpInput): string {
  const names = input.checks.map((check) => check.name)
  const tails = input.checks.map((check) => {
    const tail = scrubPaths(check.tail.trimEnd()).slice(-TAIL_LIMIT)
    return `The check \`make ${check.name}\` was red:\n\n\`\`\`\n${tail}\n\`\`\``
  })
  return [
    `title: Make ${names.join(' and ')} green after the merge of ${input.ticket}`,
    `cites: ${input.cites.join(', ')}`,
    'blocked_by:',
    'stories:',
    `touches: ${input.touches.join(', ')}`,
    '',
    '## What to build',
    '',
    `The merge of ${input.ticket} onto the main line ran each of its checks once on the merged tree, and ${names.length === 1 ? 'one was' : 'some were'} red. The merge went on. Decide whether the check or the code is wrong, and make every check below green on the main line.`,
    '',
    ...tails.flatMap((tail) => [tail, '']),
    '## Acceptance criteria',
    '',
    ...names.map((name) => `- [ ] \`make ${name}\` is green on the main line.`),
    '',
    '## Checks',
    '',
    ...names.map((name) => `- \`make ${name}\``),
    '',
  ].join('\n')
}
