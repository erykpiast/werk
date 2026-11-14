// Held-out tests of plan-stage/05: the pure ticket shape measure.
import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const { ticketShape } = (await import(resolve(root, "server/ticket/shape.ts"))) as {
  ticketShape: (t: { number: number; blockedBy: number[] }[]) => {
    problems: string[];
    chain: number[];
    reach: Map<number, number>;
  };
};
const mk = (edges: Record<number, number[]>, n: number) =>
  Array.from({ length: n }, (_, i) => ({ number: i + 1, blockedBy: edges[i + 1] ?? [] }));
const chain = (n: number) =>
  mk(Object.fromEntries(Array.from({ length: n - 1 }, (_, i) => [i + 2, [i + 1]])), n);

describe("shape", () => {
  test("05.1 chain of seven", () => {
    const p = ticketShape(chain(7)).problems;
    expect(p).toHaveLength(1);
    expect(p[0]).toContain("7 tickets");
    for (let i = 1; i <= 7; i++) expect(p[0]).toContain(`#${i}`);
  });
  test("05.2 chain of six", () => {
    expect(ticketShape(chain(6)).problems).toEqual([]);
  });
  test("05.3 bottleneck", () => {
    const p = ticketShape(mk({ 2: [1], 3: [2], 4: [2], 5: [2], 6: [2], 7: [2], 8: [1] }, 8)).problems;
    expect(p).toHaveLength(1);
    expect(p[0]).toContain("#2");
    expect(p[0]).toContain("5 of the other");
  });
  test("05.4 no false results", () => {
    const star = ticketShape(mk({ 2: [1], 3: [1], 4: [1], 5: [1], 6: [1], 7: [1], 8: [1] }, 8));
    expect(star.problems.filter((x) => x.includes("#1"))).toEqual([]);
    const small = ticketShape(mk({ 2: [1], 3: [2], 4: [2], 5: [2], 6: [2], 7: [1] }, 7));
    expect(small.problems.filter((x) => x.includes("#2"))).toEqual([]);
    expect(Array.isArray(ticketShape(mk({ 3: [99] }, 3)).problems)).toBe(true);
    expect(Array.isArray(ticketShape(mk({ 4: [5], 5: [4] }, 5)).problems)).toBe(true);
  });
});
