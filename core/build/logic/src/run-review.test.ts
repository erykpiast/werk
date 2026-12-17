import { expect, test } from 'bun:test'
import { buildDigest } from './digest.ts'
import { parseReviewReport, RUN_REVIEW_ROLE, reviewLines, reviewTag, runReviewPrompt } from './run-review.ts'

test('the review has its own role and a session tag that names the run', () => {
  expect(RUN_REVIEW_ROLE).toBe('run-review')
  expect(reviewTag('app.r1')).toBe('app.r1.run-review')
})

test('the review prompt lists every card the run proposed and tells the agent to accept nothing', () => {
  const text = runReviewPrompt({
    run: 'app.r1',
    subtree: 'app',
    cards: [
      { id: 'a-d1', title: 'A rule', why: 'because', parent: 'a' },
      { id: 'planned', title: 'Planned', why: 'w', parent: '' },
    ],
  })
  expect(text).toContain('- #a-d1 — A rule (refines #a)\n  why: because')
  expect(text).toContain('- #planned — Planned\n  why: w')
  expect(text).toContain('never run `werk accept`')
  expect(text).toContain('werk propose <id>')
  expect(runReviewPrompt({ run: 'r', subtree: 's', cards: [] })).toContain('The run proposed no card.')
})

test('the report is read from the lines of JSON, and a line that lacks a card, a group or a sentence is passed over', () => {
  const answer = [
    'Done.',
    '{"group": "Limits", "card": "#a-d1", "sentence": "A rule that stays.", "change": "kept"}',
    '- {"group": "Limits", "card": "b", "sentence": "A rule that moved.", "change": "moved under #c"}',
    '{"group": "Other", "card": "c", "sentence": "No change field."}',
    '{"group": "", "card": "d", "sentence": "no group"}',
    '{"group": "Other", "card": "e"}',
    '{"group": "Other", "card": "f", "sentence": "broken',
    '[1, 2]',
    '{not json}',
    'null',
    '{"group": 4, "card": "g", "sentence": "x"}',
  ].join('\n')
  expect(parseReviewReport(answer)).toEqual([
    { group: 'Limits', card: 'a-d1', sentence: 'A rule that stays.', change: 'kept' },
    { group: 'Limits', card: 'b', sentence: 'A rule that moved.', change: 'moved under #c' },
    { group: 'Other', card: 'c', sentence: 'No change field.', change: '' },
  ])
})

const review = {
  entries: [
    { group: 'Limits', card: 'a', sentence: 'Kept.', change: 'kept' },
    { group: 'Names', card: 'b', sentence: 'Reworked.', change: 'discarded #x, proposed #b' },
    { group: 'Limits', card: 'c', sentence: 'No change.', change: '' },
  ],
  discarded: ['x'],
  proposed: ['b'],
  amended: ['y'],
  dropped: false,
}

test('the digest lists the cards in groups, one sentence each, with what was merged, moved or discarded, and the review own writes', () => {
  expect(reviewLines(review)).toEqual([
    '### Limits',
    '- #a: Kept. (kept)',
    '- #c: No change.',
    '### Names',
    '- #b: Reworked. (discarded #x, proposed #b)',
    'The review discarded #x; proposed #b; proposed an amend of #y.',
  ])
  expect(reviewLines({ ...review, entries: [], discarded: [], proposed: [], amended: [] })).toEqual([])
})

test('an accept that carried the review session tag drops its report, and the digest says so', () => {
  const lines = reviewLines({ ...review, dropped: true })
  expect(lines[0]).toContain('Its result is dropped.')
  expect(lines.join('\n')).not.toContain('### Limits')
  expect(lines.at(-1)).toContain('discarded #x')
})

test('the run digest shows the review groups, and falls back to one line per proposed card when no review ran', () => {
  const input = { run: 'w.r1', subtree: 'w', tickets: [], mainChecks: [], proposed: [{ id: 'w-01-d1', rule: 'A rule.' }] }
  expect(buildDigest(input)).toContain('## Cards the run proposed\n- #w-01-d1: A rule.')
  const grouped = buildDigest({ ...input, review })
  expect(grouped).toContain('## Cards the run proposed\n### Limits\n- #a: Kept. (kept)')
  expect(grouped).not.toContain('- #w-01-d1: A rule.')
  expect(buildDigest({ run: 'w.r1', subtree: 'w', tickets: [], mainChecks: [] })).not.toContain('Cards the run proposed')
  // A review that did nothing leaves the plain list.
  const idle = buildDigest({ ...input, review: { entries: [], discarded: [], proposed: [], amended: [], dropped: false } })
  expect(idle).toContain('- #w-01-d1: A rule.')
})
