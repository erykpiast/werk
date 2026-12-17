import { expect, test } from 'bun:test'
import { buildDigest, createDigestRegistry, type DigestInput } from './digest.ts'

const input: DigestInput = {
  run: 'w.r1',
  subtree: 'w',
  tickets: [
    { id: 'w/01', title: 'One', column: 'done', reason: '', passes: 3, cost: 1.5 },
    { id: 'w/02', title: 'Two', column: 'done', reason: '', passes: 1, cost: 0.255 },
    { id: 'w/03', title: 'Three', column: 'blocked', reason: 'stuck: the retry cap', passes: 5, cost: 4 },
    { id: 'w/04', title: 'Four', column: 'blocked', reason: 'waits for w/03', passes: 0, cost: 0 },
  ],
}

test('the digest lists the merged tickets with their passes and cost, then the tickets not built with where each stopped', () => {
  const text = buildDigest(input)
  expect(text).toBe(
    [
      '# Run w.r1 over w',
      '',
      '## Merged tickets',
      '- w/01 One: 3 passes, $1.50',
      '- w/02 Two: 1 pass, $0.26',
      '',
      '## Tickets not built',
      '- w/03 Three: blocked, stuck: the retry cap',
      '- w/04 Four: blocked, waits for w/03',
      '',
    ].join('\n'),
  )
})

test('a section with nothing to say is left out, and a section that another feature registers prints by its rank', () => {
  const text = buildDigest({ ...input, tickets: input.tickets.slice(0, 1) })
  expect(text).not.toContain('Tickets not built')
  const registry = createDigestRegistry()
  registry.register({ name: 'late', title: 'Late', rank: 90, lines: () => ['- last'] })
  registry.register({ name: 'early', title: 'Early', rank: 10, lines: () => ['- first'] })
  registry.register({ name: 'empty', title: 'Empty', rank: 50, lines: () => [] })
  expect(buildDigest(input, registry)).toBe('# Run w.r1 over w\n\n## Early\n- first\n\n## Late\n- last\n')
})
