import { expect, test } from 'bun:test'
import { buildDigest, createDigestRegistry, type DigestInput } from './digest.ts'

const input: DigestInput = {
  run: 'w.r1',
  subtree: 'w',
  tickets: [
    { id: 'w/01', title: 'One', column: 'done', reason: '', passes: 3, cost: 1.5, blockedBy: [], masked: [] },
    {
      id: 'w/02',
      title: 'Two',
      column: 'done',
      reason: '',
      passes: 1,
      cost: 0.255,
      blockedBy: [],
      masked: [{ check: 'test', tests: ['adds an item'] }],
    },
    { id: 'w/03', title: 'Three', column: 'blocked', reason: 'stuck: the retry cap', passes: 5, cost: 4, blockedBy: [], masked: [] },
    { id: 'w/04', title: 'Four', column: 'blocked', reason: 'waits for w/03', passes: 0, cost: 0, blockedBy: ['w/03'], masked: [] },
  ],
  mainChecks: [],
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
      '## Parked tickets',
      '- w/03 Three: stuck: the retry cap; waiting on it: w/04',
      '',
      '## Tests that merged red and were red on the base too',
      '- w/02 make test: adds an item',
      '',
      '## Measures',
      'main line red: 0 of 0 checks (base 0 of 0, held-out 0 of 0)',
      'arbiter: 0 starts (gap 0, dispute 0)',
      'tickets over the money flag line: 0, 0 of them went green',
      '',
    ].join('\n'),
  )
})

test('a section with nothing to say is left out, and a section that another feature registers prints by its rank', () => {
  const text = buildDigest({ ...input, tickets: input.tickets.slice(0, 1) })
  expect(text).not.toContain('Tickets not built')
  expect(text).not.toContain('Parked tickets')
  const registry = createDigestRegistry()
  registry.register({ name: 'late', title: 'Late', rank: 90, lines: () => ['- last'] })
  registry.register({ name: 'early', title: 'Early', rank: 10, lines: () => ['- first'] })
  registry.register({ name: 'empty', title: 'Empty', rank: 50, lines: () => [] })
  expect(buildDigest(input, registry)).toBe('# Run w.r1 over w\n\n## Early\n- first\n\n## Late\n- last\n')
})

test('a parked ticket names every ticket that waits on it, directly or through others, and says when none does', () => {
  const ticket = (id: string, column: string, reason: string, blockedBy: string[] = []) => ({
    id,
    title: id,
    column,
    reason,
    passes: 0,
    cost: 0,
    blockedBy,
    masked: [],
  })
  const text = buildDigest({
    ...input,
    tickets: [
      ticket('w/01', 'blocked', 'stuck: no progress'),
      ticket('w/02', 'blocked', 'waits for w/01', ['w/01']),
      ticket('w/03', 'blocked', 'waits for w/02', ['w/02']),
      ticket('w/04', 'done', '', ['w/01']),
      ticket('w/05', 'blocked', 'stuck: the merge conflicted 10 times in a row'),
    ],
  })
  expect(text).toContain('- w/01 w/01: stuck: no progress; waiting on it: w/02, w/03')
  expect(text).toContain('- w/05 w/05: stuck: the merge conflicted 10 times in a row; nothing waits on it')
})

test('the measures count the red main-line checks by where they were seen, one entry for each, and print zero as zero', () => {
  const mainChecks = [
    { commit: 'a', check: 'test', red: true, seen: 'base' as const },
    { commit: 'a', check: 'lint', red: false, seen: 'base' as const },
    { commit: 'b', check: 'test', red: true, seen: 'held-out' as const },
    { commit: 'b', check: 'lint', red: false, seen: 'held-out' as const },
  ]
  expect(buildDigest({ ...input, mainChecks })).toContain('main line red: 2 of 4 checks (base 1 of 2, held-out 1 of 2)')
  expect(buildDigest({ ...input, mainChecks: mainChecks.slice(1, 2) })).toContain('main line red: 0 of 1 checks (base 0 of 1, held-out 0 of 0)')
})

test('the digest lists the held-out steps that are not green before the merged tickets, and a green step is no line', () => {
  const held = [
    { step: 's1', text: 'Given a\nThen b', result: 'left' as const, note: 'red on two passes in a row' },
    { step: 's2', text: 'Given c\nThen d', result: 'green' as const, note: '' },
  ]
  const text = buildDigest({ ...input, tickets: [{ ...(input.tickets[0] as DigestInput['tickets'][number]), held }] })
  expect(text).toContain(
    '## Held-out steps that are not green\n- w/01 s1 left the gate: Given a Then b (red on two passes in a row)\n\n## Merged tickets',
  )
  expect(text).not.toContain('s2')
})

test("the digest lists the final run's red steps and its not-run steps as separate sections, and a green step is no line", () => {
  const heldFinal = [
    { step: 's1', text: 'Given a\nThen b', result: 'red' as const, note: 'no such page' },
    { step: 's2', text: 'Given c\nThen d', result: 'not-run' as const, note: 'the binder hit its time limit' },
    { step: 's3', text: 'Given e\nThen f', result: 'green' as const, note: '' },
  ]
  const text = buildDigest({ ...input, tickets: [{ ...(input.tickets[0] as DigestInput['tickets'][number]), heldFinal }] })
  expect(text).toContain('## Held-out steps red in the final run\n- w/01 s1 red in the final run: Given a Then b (no such page)')
  expect(text).toContain(
    '## Held-out steps not run in the final run\n- w/01 s2 not run in the final run: Given c Then d (the binder hit its time limit)',
  )
  expect(text).not.toContain('s3')
})

test('the digest counts the tickets over the money flag line and how many of them went green', () => {
  const tickets = input.tickets.map((t) => (t.id === 'w/01' || t.id === 'w/03' ? { ...t, overBudget: true } : t))
  expect(buildDigest({ ...input, tickets })).toContain('tickets over the money flag line: 2, 1 of them went green')
})

test('a run that stopped starting builds because of its budget names the budget, above the tickets it did not build', () => {
  const text = buildDigest({ ...input, budget: { limit: 10, spent: 12.5 } })
  expect(text).toContain('## Run budget\n- The run budget of $10.00 was spent ($12.50)')
  expect(text.indexOf('## Run budget')).toBeLessThan(text.indexOf('## Tickets not built'))
  expect(buildDigest(input)).not.toContain('Run budget')
})

test('the measures count the arbiter starts by cause, print zero as zero, and say one start in the singular', () => {
  expect(buildDigest(input)).toContain('arbiter: 0 starts (gap 0, dispute 0)')
  expect(buildDigest({ ...input, arbiter: { gap: 1, dispute: 1 } })).toContain('arbiter: 2 starts (gap 1, dispute 1)')
  expect(buildDigest({ ...input, arbiter: { gap: 0, dispute: 1 } })).toContain('arbiter: 1 starts (gap 0, dispute 1)')
})

test('the questions only a person can answer come first, then the rulings and the advice after the decisions', () => {
  const text = buildDigest({
    ...input,
    proposed: [{ id: 'w-01-d1', rule: 'A rule.' }],
    questions: [{ ticket: 'w/03', title: 'Three', question: 'Which account pays?' }],
    rulings: [{ ticket: 'w/01', item: 'scope', ruling: 'waived', reason: 'The ticket asks for it.' }],
    advice: [{ ticket: 'w/02', pass: 2, gap: 'The sort order.' }],
  })
  expect(text.indexOf('## Questions only a person can answer\n- w/03 Three: Which account pays?')).toBeGreaterThan(0)
  const order = [
    '## Questions only',
    '## Cards the run proposed',
    '## Rulings on disputed grader findings\n- w/01 scope: waived. The ticket asks for it.',
    '## Choices that no card or decision gives (advice)\n- w/02 pass 2: The sort order.',
    '## Merged tickets',
  ].map((h) => text.indexOf(h))
  expect(order.every((at) => at >= 0)).toBe(true)
  expect([...order].sort((a, b) => a - b)).toEqual(order)
})
