import { describe, expect, test } from 'bun:test'
import { MAX_DEPTH, planShape, shapeFeedback, shapeProblems } from './plan-shape.ts'

const chain = (n: number) => Array.from({ length: n }, (_, i) => ({ num: i + 1, blockedBy: i ? [i] : [] }))

describe('the shape of a plan (#plan-shape)', () => {
  test('the longest chain and the ticket the most others wait on', () => {
    const s = planShape([
      { num: 1, blockedBy: [] },
      { num: 2, blockedBy: [1] },
      { num: 3, blockedBy: [2] },
      { num: 4, blockedBy: [1] },
      { num: 5, blockedBy: [] },
    ])
    // Ticket 1 is a root, so ticket 2 is the widest that counts.
    expect(s).toEqual({ count: 5, longest: [1, 2, 3], widest: { num: 2, waiting: 1 } })
    expect(planShape([{ num: 1, blockedBy: [] }])).toEqual({ count: 1, longest: [1] })
  })

  test('a cycle or a blocker that is not in the plan ends a chain', () => {
    expect(
      planShape([
        { num: 1, blockedBy: [2] },
        { num: 2, blockedBy: [1] },
      ]).longest.length,
    ).toBeLessThanOrEqual(2)
    expect(planShape([{ num: 1, blockedBy: [99] }]).longest).toEqual([1])
  })

  test('a chain longer than the limit, and a ticket that holds back more than half, are problems', () => {
    expect(shapeProblems(planShape(chain(MAX_DEPTH)))).toEqual([])
    const deep = shapeProblems(planShape(chain(MAX_DEPTH + 1)))
    expect(deep[0]).toBe(
      `The longest chain of blocked_by holds 7 tickets (01 -> 02 -> 03 -> 04 -> 05 -> 06 -> 07); at most ${MAX_DEPTH} may follow one another.`,
    )
    // A scaffold root that every ticket needs is fine; a ticket below it that six of seven
    // others wait on is a bottleneck.
    const scaffold = [{ num: 1, blockedBy: [] }, ...Array.from({ length: 7 }, (_, i) => ({ num: i + 2, blockedBy: [1] }))]
    expect(shapeProblems(planShape(scaffold))).toEqual([])
    const neck = [
      { num: 1, blockedBy: [] },
      { num: 2, blockedBy: [1] },
      ...Array.from({ length: 6 }, (_, i) => ({ num: i + 3, blockedBy: [2] })),
    ]
    expect(shapeProblems(planShape(neck))).toEqual([
      '6 of the other 7 tickets wait on ticket 02; no ticket may hold back more than half of the others.',
    ])
    // A small plan may fan out.
    expect(shapeProblems(planShape(neck.slice(0, 5)))).toEqual([])
  })

  test('the feedback names each problem and keeps the stories and the cards', () => {
    const f = shapeFeedback(['A', 'B'])
    expect(f).toContain('- A\n- B')
    expect(f).toContain('Keep every story delivered and every card cited.')
  })
})
