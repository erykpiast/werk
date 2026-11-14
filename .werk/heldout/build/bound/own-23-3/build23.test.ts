// Held-out steps of build/23: the last counted pass and small grader gaps, at the command line with the scripted agent.
import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { foldBoard } from "../server/board/fold";
import { loadBoardEventTypes } from "../server/board/load-events";
import { loadEventTypes } from "../server/map/load-events";
import { ownChecks } from "../server/ticket/own-checks";
import { parseTicket } from "../server/ticket/parse";
import { type Ctx, boardEvents, cleanup, edit, launches, okReply, setup, TICKET, werk } from "./lib-bind";

setDefaultTimeout(240000);
await loadBoardEventTypes();
await loadEventTypes();
afterAll(cleanup);

const result = { type: "result", total_cost_usd: 0.1, usage: { input_tokens: 1, output_tokens: 1 } };
const verdict = (line: string, score: number, gap = "", extra: object = {}) => ({ line, score, gap, ...extra });
const grade = (...verdicts: object[]) => [{ event: { ...result, result: JSON.stringify({ verdicts }) } }];
const clean = [{ event: { ...result, result: JSON.stringify({ findings: [] }) } }];
const rep = <T>(item: T, n = 8) => Array.from({ length: n }, () => item);

const decide = (c: Ctx, id: string) => {
  for (const argv of [
    ["add", id, "--title", `Card ${id}`, "--why", "w", "--parent", "what", "--who", "me"],
    ["accept", id, "--actor", "you"],
    ["kill", id, "--form", "revisit"],
    ["status", id, "decided"],
  ]) {
    const r = werk(c, ...argv);
    if (r.code !== 0) throw new Error(`${argv.join(" ")}: ${r.err}${r.out}`);
  }
};

const noEdit = okReply();
const makesOk = okReply(edit("ok.txt", "yes\n"));

/** Pass 1 fails on code (no ok.txt); the later passes create it. */
async function project(prefix: string, card: string, tickets: string[], graderReplies: object[][]) {
  const c = await setup(prefix, { tickets });
  decide(c, card);
  const text = TICKET.replace("cites: a", `cites: ${card}`);
  for (const [i] of tickets.entries()) writeFileSync(join(c.map, "plans", "app", "tickets", `0${i + 1}-thing.md`), text);
  return c;
}
function script(c: Ctx, builder: object[][], grader: object[][]) {
  writeFileSync(
    c.script,
    JSON.stringify({
      roles: {
        builder: { replies: builder },
        grader: { replies: grader },
        reviewer: { replies: rep(clean) },
        arbiter: { replies: [] },
      },
    }),
  );
}
const lines = (card: string, cardGrade: object, c1 = 4) => [
  verdict("c1", c1),
  { ...verdict(`card:${card}`, 4), ...cardGrade },
  verdict("card:what", 4),
  verdict("scope", 5),
];
const board = (c: Ctx) => foldBoard(readFileSync(join(c.map, "board.jsonl"), "utf8")).board;
const passes = (c: Ctx) => boardEvents(c).filter((e) => e.type === "pass_recorded");
const folder = (c: Ctx) => join(c.map, "plans", "app", "tickets");
const GAP = "The retry limit is read in src/pipeline/limits.ts and not in the config, see tests/limits.test.ts line 14";

describe("23", () => {
  test("23.1 the last counted pass fails only on one small gap and the ticket merges", async () => {
    const c = await project("b23-1", "a", ["app/1", "app/2"], []);
    const small = grade(...lines("a", verdict("card:a", 2, "it differs in grade.ts")));
    script(c, [noEdit, makesOk, makesOk], rep(small));
    expect(readdirSync(folder(c)).length).toBe(2);
    const r = werk(c, "build", "app/2", "--cap", "2");
    expect(r.err + r.out).toContain("green");
    expect(passes(c).map((p) => p.result)).toEqual(["red", "green"]);
    const b = board(c);
    expect(["merging", "done"]).toContain(b.tickets.get("app/2")?.column ?? "");
    const moves = boardEvents(c).filter((e) => e.type === "ticket_moved" && e.id === "app/2").map((e) => e.to);
    expect(moves).toContain("merging");
    const filed = b.tickets.get("app/3");
    expect(filed).toBeDefined();
    expect((filed as any).source).toBe("app/2");
    expect(readdirSync(folder(c)).some((f) => f.startsWith("03-"))).toBe(true);
  });

  test("23.2 the follow-up cites the card, quotes the gap with bare file names, and waits on the source", async () => {
    const c = await project("b23-2", "build-grade-defer", ["app/1", "app/2"], []);
    const small = grade(...lines("build-grade-defer", verdict("card:build-grade-defer", 2, GAP)));
    script(c, [noEdit, makesOk, makesOk], rep(small));
    const r = werk(c, "build", "app/2", "--cap", "2");
    expect(r.err + r.out).toContain("green");
    const file = readdirSync(folder(c)).find((f) => f.startsWith("03-"));
    expect(file).toBeDefined();
    const text = readFileSync(join(folder(c), file as string), "utf8");
    const t = parseTicket(file as string, text);
    expect(text).toMatch(/cites:.*build-grade-defer/);
    expect(text).toContain("limits.ts");
    expect(text).toContain("limits.test.ts");
    expect(text).not.toMatch(/\w+\/[\w.-]+\.\w+/);
    expect(text).not.toContain("src/");
    expect(text).not.toContain("tests/");
    expect(text).toMatch(/blocked_by:\s*2\s*$/m);
    expect(ownChecks(t)).toEqual([]);
    const filed = board(c).tickets.get("app/3");
    expect(filed?.column).toBe("blocked");
    expect(filed?.blockedBy).toEqual(["app/2"]);
  });

  test("23.3 the last counted pass that fails an acceptance criterion stays red", async () => {
    const c = await project("b23-3", "a", ["app/1"], []);
    const thin = grade(...lines("a", {}, 2).map((l, i) => (i === 0 ? { ...l, gap: "ok.txt is thin" } : l)));
    script(c, [noEdit, makesOk, makesOk], rep(thin));
    const r = werk(c, "build", "app/1", "--cap", "2");
    expect(r.code).not.toBe(0);
    const ps = passes(c);
    expect(ps.at(-1)?.result).toBe("red");
    const b = board(c);
    expect(["merging", "done", "building"]).not.toContain(b.tickets.get("app/1")?.column ?? "");
    expect(boardEvents(c).filter((e) => e.type === "ticket_moved" && e.to === "merging")).toEqual([]);
    expect(b.tickets.has("app/2")).toBe(false);
  });

  test("23.4 a small gap before the last counted pass fails the pass", async () => {
    const c = await project("b23-4", "a", ["app/1"], []);
    const small = grade(...lines("a", verdict("card:a", 2, "it differs in grade.ts")));
    const ok = grade(...lines("a", {}));
    script(c, [makesOk, makesOk, makesOk], [small, ...rep(ok)]);
    const r = werk(c, "build", "app/1", "--cap", "3");
    expect(r.code).toBe(0);
    const [first] = passes(c);
    expect(first).toMatchObject({ result: "red", cause: "judge" });
    const messages = launches(c).filter((l) => l.type === "message" && l.role === "builder");
    expect(messages.length).toBeGreaterThan(1);
    expect(messages[1].text).toContain("it differs in");
    expect(board(c).tickets.has("app/2")).toBe(false);
  });

  test("23.5 a gap that only a person can settle stays red on the last counted pass", async () => {
    const c = await project("b23-5", "a", ["app/1"], []);
    const decision = { question: "Which sort order?", options: [{ label: "by date" }, { label: "by name" }] };
    const needs = grade(...lines("a", verdict("card:a", 2, "no card says the sort order", { decision })));
    script(c, [noEdit, makesOk, makesOk], rep(needs));
    const r = werk(c, "build", "app/1", "--cap", "2");
    const ps = passes(c);
    expect(ps.at(-1)?.result).toBe("red");
    expect(boardEvents(c).filter((e) => e.type === "ticket_moved" && e.to === "merging")).toEqual([]);
    expect(board(c).tickets.has("app/2")).toBe(false);
    expect(r.code).not.toBe(0);
  });
});
