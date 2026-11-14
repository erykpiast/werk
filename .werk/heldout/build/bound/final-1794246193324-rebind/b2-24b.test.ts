// Held-out steps of build/24: the step author writes the held-out steps while the builder builds,
// the builder never sees them, and a changed source card sends a step back to the author.
import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openBoard } from "../server/board/store";
import { loadEventTypes } from "../server/map/load-events";
import { cardVersions } from "../server/ticket/card-version";
import {
  boardEvents,
  type Ctx,
  cleanup,
  git,
  launches,
  pipelineEvents,
  setup,
  werk,
} from "./lib-b2";

setDefaultTimeout(180000);
afterAll(cleanup);

const res = { type: "result", total_cost_usd: 0.1, usage: { input_tokens: 1, output_tokens: 1 } };
const reply = (...steps: object[]) => [...steps, { event: res }];
const json = (data: object) => [{ event: { ...res, result: JSON.stringify(data) } }];
const many = (r: object[], n = 12) => Array.from({ length: n }, () => r);
const verdicts = (ids: string[]) =>
  json({ verdicts: ids.map((line) => ({ line, score: 4, gap: "" })) });

const STEP_A = "Given a person who opened the thing\nWhen the person looks at it\nThen the person sees that ok shows";
const STEP_B = "Given a person who opened the other thing\nWhen the person asks for more\nThen the person sees the more";
const AUTHORED = json({
  steps: [
    { text: STEP_A, cards: ["a"] },
    { text: STEP_B, cards: ["b"] },
  ],
});
const BRIEF_MARK = "Make ok.txt exist.";

const decideCard = (c: Ctx, id: string, title: string, decided: boolean) => {
  const steps = decided
    ? [
        ["add", id, "--title", title, "--why", "A reason."],
        ["who", id, "me"],
        ["kill", id, "--form", "revisit"],
        ["status", id, "decided"],
        ["accept", id, "--actor", "you"],
      ]
    : [
        ["add", id, "--title", title, "--why", "A reason.", "--status", "open", "--who", "you"],
        ["accept", id, "--actor", "you"],
      ];
  for (const args of steps) {
    const r = werk(c, ...args);
    if (r.code !== 0) throw new Error(`${args.join(" ")}: ${r.err}${r.out}`);
  }
};

/** A project whose ticket cites cards a and b, with a scripted builder, grader, reviewer and step author. */
async function project(opts: { decided: boolean; author: object[][]; builder?: object[][]; makefile?: string }) {
  const c = await setup("b24x", { makefile: opts.makefile ?? "test:\n\t@test -f ok.txt\n" });
  decideCard(c, "a", "The thing is shown", opts.decided);
  decideCard(c, "b", "The other thing is shown", opts.decided);
  const tf = join(c.map, "plans", "app", "tickets", "01-thing.md");
  writeFileSync(tf, readFileSync(tf, "utf8").replace("cites: a", "cites: a, b"));
  const ids = ["c1", "card:what", "scope", ...(opts.decided ? ["card:a", "card:b"] : [])];
  writeFileSync(
    c.script,
    JSON.stringify({
      roles: {
        builder: { replies: opts.builder ?? many(reply({ edit: { path: "ok.txt", content: "yes\n" } })) },
        grader: { replies: many(verdicts(ids)) },
        reviewer: { replies: many(json({ findings: [] })) },
        "step-author": { replies: opts.author },
      },
    }),
  );
  return c;
}
const setRoles = (c: Ctx, change: Record<string, object[][]>) => {
  const script = JSON.parse(readFileSync(c.script, "utf8"));
  for (const [role, replies] of Object.entries(change)) script.roles[role] = { replies };
  writeFileSync(c.script, JSON.stringify(script));
};
const build = (c: Ctx) => werk(c, "build", "app/1");
const stepsFile = (c: Ctx) =>
  JSON.parse(readFileSync(join(c.map, "steps", "app-1.json"), "utf8")) as {
    steps: { id: string; text: string; cards: Record<string, number>; notRun?: string }[];
  };
const role = (c: Ctx, name: string, type: string) =>
  launches(c).filter((l) => l.role === name && l.type === type) as Record<string, any>[];
const again = async (c: Ctx) => {
  (await openBoard(c.map)).write([{ type: "ticket_moved", id: "app/1", to: "ready", reason: "build again" }]);
  return build(c);
};

describe("24", () => {
  test("24.1 a build start writes held-out steps bound to the card versions", async () => {
    const c = await project({
      decided: true,
      // The author lists its own folder: it must hold no code.
      author: [reply({ run: { command: "ls -A" } }, { event: { ...res, result: JSON.stringify({ steps: [{ text: STEP_A, cards: ["a"] }, { text: STEP_B, cards: ["b"] }] }) } })],
    });
    const r = build(c);
    expect(r.code, r.out + r.err).toBe(0);
    // A step author session starts beside the first builder pass.
    expect(role(c, "step-author", "launch")).toHaveLength(1);
    const log = pipelineEvents(c);
    const started = (step: string) => log.find((e) => e.type === "step_started" && e.step === step);
    expect(started("step-author")).toBeDefined();
    const builder = started("builder") as Record<string, any>;
    const author = started("step-author") as Record<string, any>;
    const authorEnd = log.find((e) => e.type === "step_ended" && e.stepId === author.stepId) as Record<string, any>;
    const builderEnd = log.find((e) => e.type === "step_ended" && e.stepId === builder.stepId) as Record<string, any>;
    // The two sessions overlap in time: the author starts before the builder ends.
    expect(Date.parse(author.at)).toBeLessThan(Date.parse(builderEnd.at));
    expect(Date.parse(builder.at)).toBeLessThan(Date.parse(authorEnd.at));
    // The author gets the brief and the decided cards, and no code.
    const prompt = role(c, "step-author", "message")[0]?.text as string;
    expect(prompt).toContain(BRIEF_MARK);
    expect(prompt).toContain("Make ok.txt exist.");
    expect(prompt).toContain("The thing is shown");
    expect(prompt).toContain("The other thing is shown");
    const listed = role(c, "step-author", "run")[0] as Record<string, any>;
    expect(listed.out.trim()).toBe("");
    // The steps sit in werk's store, outside every builder worktree and outside the target repository.
    const file = join(c.map, "steps", "app-1.json");
    expect(existsSync(file)).toBe(true);
    const trees = git(c.target, "worktree", "list", "--porcelain")
      .split("\n")
      .filter((l) => l.startsWith("worktree "))
      .map((l) => l.slice("worktree ".length));
    for (const tree of trees) expect(file.startsWith(`${tree}/`)).toBe(false);
    expect(git(c.target, "ls-tree", "-r", "--name-only", "werk-ticket/app/1")).not.toContain("app-1.json");
    // Each step names its source card and the version of that card.
    const { steps } = stepsFile(c);
    expect(steps).toHaveLength(2);
    for (const s of steps) {
      expect(Object.keys(s.cards).length).toBeGreaterThan(0);
      for (const [id, version] of Object.entries(s.cards)) {
        expect(["a", "b"]).toContain(id);
        expect(Number.isInteger(version) && version >= 1).toBe(true);
      }
    }
    expect(steps[0]?.cards).toEqual({ a: expect.any(Number) });
    expect(steps[1]?.cards).toEqual({ b: expect.any(Number) });
    // Each step is a Given, When, Then scenario with no selector, file or function.
    for (const s of steps) {
      expect(s.text).toMatch(/^Given .+\nWhen .+\nThen .+/);
      expect(s.text).not.toMatch(/`|\.(ts|tsx|js|css|html)\b|\(\)|data-testid|#[a-z-]+\b/);
    }
    // The prompt the author got states that rule.
    expect(prompt).toMatch(/never names a selector, a file or a function/);
  });

  test("24.2 the builder's brief holds none of the step text", async () => {
    // Pass 1 is red on its own code (bad.txt breaks the check), so two builder briefs exist.
    const c = await project({
      decided: true,
      author: [AUTHORED],
      makefile: "test:\n\t@if [ -f bad.txt ]; then echo bad; exit 1; fi\n",
      builder: [
        reply({ edit: { path: "bad.txt", content: "x\n" } }),
        reply({ run: { command: "rm -f bad.txt" } }, { edit: { path: "ok.txt", content: "yes\n" } }),
        ...many(reply({ edit: { path: "ok.txt", content: "yes\n" } })),
      ],
    });
    const r = build(c);
    expect(r.code, r.out + r.err).toBe(0);
    expect(stepsFile(c).steps).toHaveLength(2);
    const briefs = role(c, "builder", "message").map((m) => m.text as string);
    expect(briefs.length).toBeGreaterThanOrEqual(2);
    const words = [...STEP_A.split("\n"), ...STEP_B.split("\n")];
    for (const brief of briefs) {
      for (const line of words) expect(brief).not.toContain(line);
      expect(brief).toContain("The thing is shown");
      expect(brief).toContain("The other thing is shown");
    }
  });

  test("24.3 a retitled source card sends its step back to the step author", async () => {
    const c = await project({ decided: false, author: [AUTHORED] });
    expect(build(c).code).toBe(0);
    const first = stepsFile(c).steps;
    // A card version is the log line of the card's latest change, so the numbers are read from the log.
    await loadEventTypes();
    const version = (id: string) =>
      cardVersions(readFileSync(join(c.map, "log.jsonl"), "utf8")).get(id) as number;
    const v1 = version("a");
    const vb = version("b");
    expect(first.map((s) => s.cards)).toEqual([{ a: v1 }, { b: vb }]);
    // The person retitles the source card of the first step: version 2.
    expect(werk(c, "retitle", "a", "The thing shows more").code).toBe(0);
    const REWRITTEN = "Given a person who opened the thing\nWhen the person looks at it\nThen the person sees that more shows";
    setRoles(c, { "step-author": [AUTHORED, json({ text: REWRITTEN })] });
    const second = await again(c);
    expect(second.code, second.out + second.err).toBe(0);
    // The step went back to the author with the current card.
    const sent = role(c, "step-author", "message");
    expect(sent).toHaveLength(2);
    expect(sent[1]?.text).toContain("The thing shows more");
    expect(sent[1]?.text).toContain(STEP_A);
    // The stored step holds the rewritten text and card version 2; the other step is unchanged.
    const stored = stepsFile(c).steps;
    expect(stored).toHaveLength(2);
    const v2 = version("a");
    expect(v2).toBeGreaterThan(v1);
    expect(stored[0]).toMatchObject({ text: REWRITTEN, cards: { a: v2 } });
    expect(stored[0]?.notRun).toBeUndefined();
    expect(stored[1]).toMatchObject({ text: STEP_B, cards: { b: vb } });
    // The card changes once more, and the author drops the step instead.
    expect(werk(c, "retitle", "a", "The thing is gone").code).toBe(0);
    setRoles(c, { "step-author": [AUTHORED, json({ text: REWRITTEN }), json({ drop: true })] });
    const third = await again(c);
    expect(third.code, third.out + third.err).toBe(0);
    const left = stepsFile(c).steps;
    expect(left.map((s) => s.text)).toEqual([STEP_B]);
    expect(boardEvents(c).some((e) => e.type === "build_started")).toBe(true);
  });
});
