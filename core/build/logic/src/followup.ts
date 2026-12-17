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
