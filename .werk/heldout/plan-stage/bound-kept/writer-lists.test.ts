// Held-out tests of plan-stage/06: the pure parser of a plan writer's lists.
import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const { parseAnswers, parseDropped } = (await import(resolve(root, "server/ticket/writer-lists.ts"))) as {
  parseAnswers: (t: string | undefined) => { entries: any[]; error?: string };
  parseDropped: (t: string | undefined) => { entries: any[]; error?: string };
};
const a = (n: number) => ({ id: `id${n}`, title: `T${n}`, why: `W${n}`, body: `B${n}` });

describe("writer lists", () => {
  test("06.1 empty answer list", () => {
    const r = parseAnswers("[]");
    expect(r.entries).toHaveLength(0);
    expect(r.error).toBeUndefined();
  });
  test("06.2 valid answer list keeps order", () => {
    const list = [a(3), a(1), a(2)];
    const r = parseAnswers(JSON.stringify(list));
    expect(r.entries).toEqual(list);
    expect(r.error).toBeUndefined();
  });
  test("06.3 broken answer lists", () => {
    const missing = parseAnswers(undefined);
    const bad = parseAnswers("{");
    const notArray = parseAnswers("{}");
    const { why: _w, ...noWhy } = a(2);
    const nw = parseAnswers(JSON.stringify([a(1), noWhy]));
    for (const r of [missing, bad, notArray, nw]) {
      expect(r.error).toBeTruthy();
      expect(r.entries).toHaveLength(0);
    }
    expect(missing.error).toContain("missing");
    expect(bad.error).toContain("not valid JSON");
    expect(notArray.error).toContain("array");
    expect(nw.error).toContain("2");
    expect(nw.error).toContain("why");
    expect(new Set([missing.error, bad.error, notArray.error, nw.error]).size).toBe(4);
  });
  test("06.4 dropped list", () => {
    const bad = parseDropped(
      JSON.stringify([{ ticket: 1, reason: "r" }, { ticket: 1.5, reason: "r" }, { ticket: 3, reason: "r" }]),
    );
    expect(bad.error).toContain("2");
    expect(bad.error).toContain("ticket");
    const empty = parseDropped(JSON.stringify([{ ticket: 1, reason: "r" }, { ticket: 2, reason: "" }]));
    expect(empty.error).toContain("2");
    expect(empty.error).toContain("reason");
    const list = [{ ticket: 5, reason: "x" }, { ticket: 2, reason: "y" }, { ticket: 9, reason: "z" }];
    const ok = parseDropped(JSON.stringify(list));
    expect(ok.entries).toEqual(list);
    expect(ok.error).toBeUndefined();
  });
});
