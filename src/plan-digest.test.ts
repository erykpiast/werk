import { describe, expect, test } from 'bun:test'
import { splitDigest } from '../web/plan-digest.js'

const DIGEST = [
  '# Run v0',
  '',
  '61 merged, 0 parked. Cost $324.03.',
  '',
  '## Parked',
  '',
  '- v0/02 stuck',
  '',
  '## Proposed cards, reviewed',
  '',
  '### Amends of decided cards',
  '- #ui-crumbs — Home alone.',
  '',
  '## Decisions the agents made',
  '',
  '- v0/02 d1: a choice',
  '',
  '## Merged',
  '',
  '- v0/02 Coverage — 5 passes, $6.32',
  '',
  '## Merged, moved or discarded',
  '',
  '- discarded #x: it contradicted y',
  '',
  '## Held-out evidence',
  '',
  '- red: 01.4 A second server',
  '',
  '## Measures',
  '',
  '- passes: 164',
].join('\n')

describe('the run digest in the plan drawer (#ui-board-plan-heldout)', () => {
  test('the rail keeps the summary, the parked tickets and the measures', () => {
    const { run } = splitDigest(DIGEST)
    expect(run).toContain('61 merged')
    expect(run).toContain('## Parked')
    expect(run).toContain('## Measures')
    expect(run).not.toContain('# Run v0')
  })

  test('the cards a person judges at G2 go to the Decisions tab', () => {
    const { cards } = splitDigest(DIGEST)
    expect(cards).toContain('#ui-crumbs')
    expect(cards).toContain('discarded #x')
    expect(cards).not.toContain('passes: 164')
  })

  test('what the Tickets, Decisions and Held-out tabs list in full is shown nowhere else', () => {
    const { run, cards } = splitDigest(DIGEST)
    for (const part of [run, cards]) {
      expect(part).not.toContain('v0/02 d1')
      expect(part).not.toContain('01.4 A second server')
      expect(part).not.toContain('5 passes, $6.32')
    }
  })

  test('a section the drawer does not know stays in the rail', () => {
    expect(splitDigest('# R\n\n## Something new\n\n- x').run).toContain('## Something new')
    expect(splitDigest(undefined)).toEqual({ run: '', cards: '' })
  })
})
