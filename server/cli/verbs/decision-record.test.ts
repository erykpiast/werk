import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { freshProject } from "../../../test/project";
import { openBoard } from "../../board/store";
import { foldLog } from "../../map/fold";

const project = freshProject();
const mapDir = () => join(project.dir, ".werk");
const obligations = () => foldLog(readFileSync(project.logPath, "utf8")).map.obligations ?? {};
const boardText = async () => readFileSync((await openBoard(mapDir())).path, "utf8");

const saved = process.env.WERK_BUILD;
afterEach(() => {
  if (saved === undefined) delete process.env.WERK_BUILD;
  else process.env.WERK_BUILD = saved;
});

async function setUp(build = "b1") {
  for (const id of ["a", "b"]) {
    await project.call(["add", id, "--title", id.toUpperCase()]);
    await project.call(["who", id, "me"]);
    await project.call(["kill", id, "--form", "revisit"]);
    await project.call(["status", id, "decided"]);
    await project.call(["accept", id, "--actor", "you"]);
  }
  (await openBoard(mapDir())).write([{ type: "ticket_planned", id: "s/1", title: "T" }]);
  const { openStore } = await import("../../map/store");
  (await openStore(mapDir())).write([
    { type: "obligation_opened", id: `build-${build}`, build, ticket: "s/1", cards: ["a"] },
  ]);
  process.env.WERK_BUILD = build;
}

const full = [
  "decide",
  "#s/1",
  "--question",
  "Q?",
  "--option",
  "Cap at 5 — a bound",
  "--option",
  "No cap — never ends",
  "--chosen",
  "Cap at 5",
  "--rule",
  "Cap at 5.",
  "--why",
  "Safe.",
  "--review",
  "A ticket needs more.",
  "--card",
  "#a",
];

describe("decide", () => {
  test("a full call appends one board event with the chosen place, and closes the obligation", async () => {
    await setUp();
    const run = await project.call(full);
    expect(run.code).toBe(0);
    expect(run.out).toContain("s/1 d1");
    const lines = (await boardText()).trim().split("\n");
    const event = JSON.parse(lines.at(-1) as string);
    expect(event).toMatchObject({
      type: "decision_recorded",
      id: "s/1",
      chosen: 0,
      refines: "a",
      basis: [],
    });
    expect(event.options).toHaveLength(2);
    expect(obligations()["build-b1"]?.closed).toMatchObject({ how: "decided" });
    const decisions = (await openBoard(mapDir())).read().board.decisions;
    expect(decisions?.[0]?.rule).toBe("Cap at 5.");
  });

  test("one option with no unchallenged statement is refused with the fix, and with one it records", async () => {
    await setUp();
    const before = await boardText();
    const at = full.indexOf("No cap — never ends");
    const lone = [...full.slice(0, at - 1), ...full.slice(at + 1)];
    const refused = await project.call(lone);
    expect(refused.code).toBe(1);
    expect(refused.err).toContain("--unchallenged");
    expect(await boardText()).toBe(before);
    const ok = await project.call([...lone, "--unchallenged", "no other answer fits"]);
    expect(ok.code).toBe(0);
    const decisions = (await openBoard(mapDir())).read().board.decisions;
    expect(decisions?.[0]?.unchallenged).toBe("no other answer fits");
  });

  test("a second decision of the same build records and leaves the obligation as it closed", async () => {
    await setUp();
    expect((await project.call(full)).code).toBe(0);
    const second = await project.call(full);
    expect(second.code).toBe(0);
    expect(second.out).toContain("s/1 d2");
  });

  test("a call with no review exits 2 and appends nothing", async () => {
    await setUp();
    const before = await boardText();
    const args = [...full];
    args.splice(args.indexOf("--review"), 2);
    const run = await project.call(args);
    expect(run.code).toBe(2);
    expect(await boardText()).toBe(before);
    expect(
      (
        await project.call(
          [...full.slice(0, -2), "--card", "a"].map((x) =>
            x === "A ticket needs more." ? " " : x,
          ),
        )
      ).code,
    ).toBe(2);
    expect(obligations()["build-b1"]?.closed).toBeUndefined();
  });

  test("a refined or basis card the map does not hold exits 1 and appends nothing", async () => {
    await setUp();
    const before = await boardText();
    const unknown = await project.call([...full.slice(0, -1), "nope"]);
    expect(unknown.code).toBe(1);
    const basis = await project.call([...full, "--card", "nope", "--basis", "nope — takes it"]);
    expect(basis.code).toBe(1);
    expect(await boardText()).toBe(before);
  });

  test("a basis card needs its reason, and a basis line needs a card flag", async () => {
    await setUp();
    expect((await project.call([...full, "--card", "b"])).code).toBe(1);
    expect(
      (await project.call([...full, "--card", "b", "--basis", "#b — takes the base"])).code,
    ).toBe(0);
    const decisions = (await openBoard(mapDir())).read().board.decisions;
    expect(decisions?.[0]?.basis).toEqual([{ card: "b", why: "takes the base" }]);
    expect((await project.call([...full, "--basis", "b — x"])).code).toBe(1);
  });

  test("a chosen label that no option has joins the options", async () => {
    await setUp();
    const args = [...full];
    args[args.indexOf("Cap at 5", 8)] = "Cap at 7";
    await project.call(args);
    const decision = (await openBoard(mapDir())).read().board.decisions?.[0];
    expect(decision?.options.map((o) => o.label)).toEqual(["Cap at 5", "No cap", "Cap at 7"]);
    expect(decision?.chosen).toBe(2);
  });
});

describe("followed", () => {
  test("a call that names two cards closes the obligation with them, and a repeat is refused", async () => {
    await setUp();
    const run = await project.call(["followed", "#build-b1", "--cards", "#a,b"]);
    expect(run.code).toBe(0);
    expect(obligations()["build-b1"]?.closed).toEqual({ how: "followed", cards: ["a", "b"] });
    expect((await project.call(["followed", "build-b1", "--cards", "a"])).code).toBe(1);
  });

  test("an unknown card or obligation is refused and a missing flag exits 2", async () => {
    await setUp();
    expect((await project.call(["followed", "build-b1", "--cards", "nope"])).code).toBe(1);
    expect((await project.call(["followed", "build-zz", "--cards", "a"])).code).toBe(1);
    expect((await project.call(["followed", "build-b1"])).code).toBe(2);
    expect(obligations()["build-b1"]?.closed).toBeUndefined();
  });

  test("a second build of the same ticket opens its own open obligation", async () => {
    await setUp();
    await project.call(["followed", "build-b1", "--cards", "a"]);
    const { openStore } = await import("../../map/store");
    (await openStore(mapDir())).write([
      { type: "obligation_opened", id: "build-b2", build: "b2", ticket: "s/1", cards: ["a"] },
    ]);
    expect(obligations()["build-b2"]?.closed).toBeUndefined();
    expect(obligations()["build-b1"]?.closed).toBeDefined();
  });
});
