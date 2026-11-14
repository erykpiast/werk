import { describe, expect, test } from "bun:test";
import { type ShapeTicket, ticketShape } from "./shape";

/** Tickets 1..n where each waits on the one before. */
function chainOf(n: number): ShapeTicket[] {
  return Array.from({ length: n }, (_, i) => ({ number: i + 1, blockedBy: i ? [i] : [] }));
}

describe("ticketShape", () => {
  test("a chain of seven gives one problem naming its length and tickets", () => {
    const shape = ticketShape(chainOf(7));
    expect(shape.chain).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(shape.problems).toHaveLength(1);
    expect(shape.problems[0]).toContain("7 tickets");
    expect(shape.problems[0]).toContain("#1 -> #2");
  });

  test("a chain of six gives no problem", () => {
    expect(ticketShape(chainOf(6)).problems).toEqual([]);
  });

  test("a non-root ticket that five of eight wait on gives one reach problem", () => {
    const tickets: ShapeTicket[] = [
      { number: 1, blockedBy: [] },
      { number: 2, blockedBy: [1] },
      ...[3, 4, 5, 6, 7].map((number) => ({ number, blockedBy: [2] })),
      { number: 8, blockedBy: [] },
    ];
    const shape = ticketShape(tickets);
    expect(shape.reach.get(2)).toBe(5);
    expect(shape.problems).toHaveLength(1);
    expect(shape.problems[0]).toContain("#2");
    expect(shape.problems[0]).toContain("5");
  });

  test("reach counts tickets that wait through others, and each once", () => {
    const shape = ticketShape([
      { number: 1, blockedBy: [] },
      { number: 2, blockedBy: [1] },
      { number: 3, blockedBy: [2, 2] },
      { number: 4, blockedBy: [2, 3] },
    ]);
    expect(shape.reach.get(2)).toBe(2);
    expect(shape.reach.get(3)).toBe(1);
  });

  test("a root that every other ticket waits on gives no problem", () => {
    const tickets = [
      { number: 1, blockedBy: [] },
      ...[2, 3, 4, 5, 6, 7, 8].map((number) => ({ number, blockedBy: [1] })),
    ];
    const shape = ticketShape(tickets);
    expect(shape.reach.has(1)).toBe(false);
    expect(shape.problems).toEqual([]);
  });

  test("a set of seven with a non-root bottleneck gives no reach problem", () => {
    const tickets: ShapeTicket[] = [
      { number: 1, blockedBy: [] },
      { number: 2, blockedBy: [1] },
      ...[3, 4, 5, 6, 7].map((number) => ({ number, blockedBy: [2] })),
    ];
    expect(ticketShape(tickets).problems).toEqual([]);
  });

  test("a cycle and a missing blocker return a result", () => {
    const cycle = ticketShape([
      { number: 1, blockedBy: [2] },
      { number: 2, blockedBy: [1] },
      { number: 3, blockedBy: [3] },
    ]);
    expect(cycle.chain.length).toBeGreaterThan(0);
    expect(cycle.reach.get(3)).toBe(0);
    const missing = ticketShape([{ number: 1, blockedBy: [99] }]);
    expect(missing.chain).toEqual([1]);
    expect(missing.problems).toEqual([]);
  });

  test("an empty set has an empty chain", () => {
    expect(ticketShape([]).chain).toEqual([]);
  });
});
