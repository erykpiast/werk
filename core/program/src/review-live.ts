/** The record that the accept of an amend writes when it starts a reviewer: the cards given, the process and the time (#map-review-live). */
export interface ReviewRecord {
  cards: string[]
  pid: number
  at: string
}

/** The record in a file's text, or undefined when the text is not a record. */
export function parseReviewRecord(text: string | undefined): ReviewRecord | undefined {
  if (text === undefined) return undefined
  let data: Partial<ReviewRecord>
  try {
    data = JSON.parse(text) as Partial<ReviewRecord>
  } catch {
    return undefined
  }
  const { cards, pid, at } = data
  if (!Array.isArray(cards) || !cards.every((card) => typeof card === 'string')) return undefined
  if (typeof pid !== 'number' || typeof at !== 'string') return undefined
  return { cards, pid, at }
}

/** The cards under review: those in the record's list while its process is alive, and only while they are still stale. */
export function underReview(record: ReviewRecord | undefined, alive: (pid: number) => boolean, stale: ReadonlySet<string>): Set<string> {
  if (record === undefined || !alive(record.pid)) return new Set()
  return new Set(record.cards.filter((card) => stale.has(card)))
}

/** The message the reviewer starts from: the cards an amend marked, and what to pass over. The instructions travel in the system prompt (#map-review-model). */
export function reviewPrompt(changed: string, cards: readonly string[]): string {
  const list = cards.map((card) => `#${card}`).join(', ')
  return [
    `The amend of #${changed} marked ${cards.length === 1 ? 'this card' : 'these cards'} stale: ${list}.`,
    'Review each one, in this order, as the review rules of your instructions say.',
    'For each card, read the card, #' +
      changed +
      ' and the reason on each link between them. Then end in a confirm that lists every link you read, or in a proposed amend.',
    'Never apply an amend: a card whose decider is the person changes only when the person accepts. Pass over a card that only waits or only carries a paused mark.',
  ].join('\n')
}
