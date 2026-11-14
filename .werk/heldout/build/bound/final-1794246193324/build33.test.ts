// Held-out steps of build/33: the run review before G2. Real `werk run` with the scripted agent.
// G2 has no code of its own in this checkout (build/34 opens it); "G2 opens" is read as the run
// process finishing and printing its digest.
import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { openStore } from "../server/map/store";
import { type Ctx, cleanup, werk } from "./lib-bind";
import { makesFile, plan, runToEnd, ticketText } from "./lib27";

setDefaultTimeout(240000);
afterAll(cleanup);

const result = { type: "result", total_cost_usd: 0.1, usage: { input_tokens: 1, output_tokens: 1 } };
const reply = (...steps: object[]) => [...steps, { event: result }];
const judged = (payload: object) => [{ event: { ...result, result: JSON.stringify(payload) } }];
const many = <T>(item: T) => Array.from({ length: 12 }, () => item);
const touch = { run: { command: 'touch "$(basename "$PWD").txt"' } };

const must = (c: Ctx, ...argv: string[]) => {
  const r = werk(c, ...argv);
  if (r.code !== 0) throw new Error(`werk ${argv.join(" ")}: ${r.out}${r.err}`);
  return r;
};
function card(c: Ctx, id: string, title: string) {
  must(c, "add", id, "--title", title, "--why", "w", "--parent", "what", "--who", "me");
  must(c, "accept", id, "--actor", "you");
  must(c, "kill", id, "--form", "revisit");
  must(c, "status", id, "decided");
}
const decideCmd = (n: number, card: string) =>
  `werk decide app/1 --question "Question ${n}?" --option "choice ${n} — small" --option "other ${n} — wide" --chosen "choice ${n}" --rule "Rule number ${n} holds" --why "reason ${n}" --review "Review ${n}" --card ${card}`;

function script(c: Ctx, builder: object[], review?: object[][]) {
  const roles: Record<string, unknown> = {
    builder: { replies: many(builder) },
    grader: {
      replies: many(
        judged({
          verdicts: [
            { line: "c1", score: 4, gap: "" },
            { line: "scope", score: 5, gap: "" },
          ],
        }),
      ),
    },
    reviewer: { replies: many(judged({ findings: [] })) },
  };
  if (review) roles["run-review"] = { replies: review };
  require("node:fs").writeFileSync(c.script, JSON.stringify({ roles }));
}
const records = (c: Ctx) =>
  readFileSync(`${c.script}.launches.jsonl`, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Record<string, any>);
const reviewLaunches = (c: Ctx) =>
  existsLaunches(c) ? records(c).filter((l) => l.type === "launch" && l.role === "run-review") : [];
const existsLaunches = (c: Ctx) => require("node:fs").existsSync(`${c.script}.launches.jsonl`);
const pipeline = (c: Ctx) =>
  readFileSync(join(c.map, "pipeline.jsonl"), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Record<string, any>);
const logEvents = (c: Ctx) =>
  readFileSync(join(c.map, "log.jsonl"), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Record<string, any>);

async function project(prefix: string, builder: object[], review?: object[][]) {
  const c = await plan(prefix, [{ n: 1, text: ticketText() }]);
  card(c, "page-write", "The page can change the map");
  card(c, "accepts-one", "Accepts are one card at a time");
  script(c, builder, review);
  return c;
}

describe("33", () => {
  test("33.1 one review session lists all three proposed cards before the run ends", async () => {
    const c = await project(
      "b33-1",
      reply(
        { run: { command: decideCmd(1, "page-write") } },
        { run: { command: decideCmd(2, "page-write") } },
        { run: { command: decideCmd(3, "accepts-one") } },
        touch,
      ),
      [reply()],
    );
    const r = await runToEnd(c, ["run", "app"]);
    expect(r.code).toBe(0);
    const ghosts = [...(await openStore(c.map)).read().map.nodes.values()].filter(
      (n) => n.ghost && n.kind === "card",
    );
    expect(ghosts.map((n) => n.id).sort()).toEqual(["app-1-d1", "app-1-d2", "app-1-d3"]);
    const launches = reviewLaunches(c);
    expect(launches).toHaveLength(1);
    const sent = records(c).filter((l) => l.type !== "launch" && JSON.stringify(l).includes("app-1-d1"));
    const text = JSON.stringify(sent);
    for (const id of ["app-1-d1", "app-1-d2", "app-1-d3"]) expect(text).toContain(`#${id}`);
    // The review step ended in the pipeline log, and it did so before the run process exited.
    const session = launches[0].env.WERK_SESSION;
    const ev = pipeline(c);
    expect(ev.some((e) => e.type === "step_started" && e.stepId === session)).toBe(true);
    expect(ev.some((e) => e.type === "step_ended" && e.stepId === session)).toBe(true);
  });

  test("33.2 the review reworks a duplicate and a contradiction and the digest shows groups", async () => {
    const groups = [
      {
        theme: "Page writes",
        cards: [
          { id: "app-1-d1", sentence: "Repeated a decided card.", action: "discarded" },
          { id: "page-write-narrow", sentence: "Sits under its parent.", action: "moved" },
        ],
      },
      {
        theme: "Accepts",
        cards: [{ id: "accepts-one", sentence: "Amended by proposal.", action: "amended" }],
      },
    ];
    const c = await project(
      "b33-2",
      reply(
        { run: { command: decideCmd(1, "page-write") } },
        { run: { command: decideCmd(2, "accepts-one") } },
        touch,
      ),
      [
        reply(
          { run: { command: "werk discard app-1-d1" } },
          {
            run: {
              command:
                'werk add page-write-narrow --title "The page writes narrow routes" --why "w" --parent page-write --who me',
            },
          },
          {
            run: {
              command:
                'werk link page-write-narrow accepts-one --type depends_on --why "takes one id"',
            },
          },
          {
            run: {
              command:
                'werk propose accepts-one --title "Accepts take many cards" --why "contradicted"',
            },
          },
          { event: { ...result, result: JSON.stringify({ groups }) } },
        ),
      ],
    );
    const r = await runToEnd(c, ["run", "app"]);
    const map = (await openStore(c.map)).read().map;
    const dumpLog = JSON.stringify(
      records(c).filter((l) => l.type !== "launch" && JSON.stringify(l).includes("werk")),
    ).slice(0, 3000);
    expect(map.nodes.has("app-1-d1"), dumpLog).toBe(false);
    const fresh = map.nodes.get("page-write-narrow");
    expect(fresh?.ghost).toBe(true);
    expect(fresh?.parent).toBe("page-write");
    expect(
      map.links.some(
        (l) => l.from === "page-write-narrow" && l.to === "accepts-one" && l.type === "depends_on",
      ),
    ).toBe(true);
    const amend = logEvents(c).filter((e) => JSON.stringify(e).includes("Accepts take many cards"));
    expect(amend.length).toBeGreaterThan(0);
    expect(map.nodes.get("accepts-one")?.title).toBe("Accepts are one card at a time");
    // Nothing was accepted after the project setup: the two setup cards and the ghosts stay as they are.
    expect(logEvents(c).filter((e) => e.type === "accepted").map((e) => e.id).sort()).toEqual([
      "accepts-one",
      "page-write",
    ]);
    expect(r.out).toContain("Page writes:");
    expect(r.out).toContain("Accepts:");
    expect(r.out).toContain("#app-1-d1 (discarded): Repeated a decided card.");
    expect(r.out).toContain("#page-write-narrow (moved): Sits under its parent.");
    expect(r.out).toContain("#accepts-one (amended): Amended by proposal.");
  });

  test("33.3 an accept with the review's session tag ends the review and drops its result", async () => {
    const groups = [{ theme: "Dropped theme", cards: [{ id: "app-1-d1", sentence: "S.", action: "kept" }] }];
    const c = await project(
      "b33-3",
      reply({ run: { command: decideCmd(1, "page-write") } }, touch),
      [
        [
          { run: { command: "werk accept app-1-d1 --actor you" } },
          { sleep: 20000 },
          { event: { ...result, result: JSON.stringify({ groups }) } },
        ],
      ],
    );
    const t0 = Date.now();
    const r = await runToEnd(c, ["run", "app"]);
    expect(Date.now() - t0).toBeLessThan(18000);
    const session = reviewLaunches(c)[0]?.env.WERK_SESSION;
    expect(session).toBeDefined();
    const acc = logEvents(c).find((e) => e.type === "accepted" && e.id === "app-1-d1");
    expect(acc?.session).toBe(session);
    expect(
      pipeline(c).some((e) => e.type === "step_ended" && e.stepId === session),
    ).toBe(true);
    expect(r.out).not.toContain("Dropped theme");
  });

  test("33.4 a run with no proposed card starts no review", async () => {
    const c = await project("b33-4", makesFile, [reply()]);
    const r = await runToEnd(c, ["run", "app"]);
    expect(r.code).toBe(0);
    expect(reviewLaunches(c)).toHaveLength(0);
    expect(r.out).not.toMatch(/\(kept\)|\(merged\)|\(moved\)|\(discarded\)|\(amended\)/);
    expect(pipeline(c).some((e) => e.step === "run-review")).toBe(false);
    expect(JSON.stringify(readFileSync(join(c.map, "board.jsonl"), "utf8"))).toContain("run_ended");
  });
});
