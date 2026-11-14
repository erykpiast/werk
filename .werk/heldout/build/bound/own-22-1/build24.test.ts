import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadBoardEventTypes } from "../server/board/load-events";
import { openBoard } from "../server/board/store";
import { loadEventTypes } from "../server/map/load-events";
import { freshenSteps } from "../server/pipeline/step-author";

setDefaultTimeout(120000);
const base = process.env.WERK_BASE as string;
const root = join(import.meta.dirname, "..");
const main = join(root, "server", "cli", "main.ts");
const fakeBin = join(root, "test", "fake-bin");
const made: string[] = [];
afterAll(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});

const TICKET = `title: Thing ticket
cites: a
blocked_by:
stories: 1
touches: thing

## What to build

Make ok.txt exist.

## Acceptance criteria

- [ ] ok.txt exists.

## Checks

- \`make test\`
`;
const STEP = "Given the thing\nWhen the user looks\nThen ok.txt shows";
const git = (cwd: string, ...args: string[]) => {
  const r = Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd });
  if (r.exitCode !== 0) throw new Error(r.stderr.toString());
  return r.stdout.toString();
};
const result = {
  type: "result",
  total_cost_usd: 0.1,
  usage: { input_tokens: 1, output_tokens: 1 },
};
const authorReply = (json: unknown) => [{ event: { ...result, result: JSON.stringify(json) } }];
const builderReply = [{ edit: { path: "ok.txt", content: "yes\n" } }, { event: result }];

type Ctx = {
  work: string;
  dir: string;
  map: string;
  target: string;
  script: string;
  env: Record<string, string>;
};
const werk = (c: Ctx, ...argv: string[]) => {
  const r = Bun.spawnSync([process.execPath, main, ...argv], { cwd: c.dir, env: c.env });
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
};
const roles = (c: Ctx, author?: object[][]) =>
  writeFileSync(
    c.script,
    JSON.stringify({
      roles: {
        builder: { replies: [builderReply] },
        ...(author ? { "step-author": { replies: author } } : {}),
      },
    }),
  );
const launches = (c: Ctx) =>
  readFileSync(`${c.script}.launches.jsonl`, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l));
const stepsFile = (c: Ctx) =>
  JSON.parse(readFileSync(join(c.map, "steps", "app-1.json"), "utf8")) as {
    steps: { id: string; text: string; cards: Record<string, number>; notRun?: string }[];
  };

async function setup(author?: object[][]): Promise<Ctx> {
  await loadBoardEventTypes();
  await loadEventTypes();
  const work = realpathSync(mkdtempSync(join(tmpdir(), "werk-heldout-b24-")));
  made.push(work);
  const dir = join(work, "p");
  cpSync(base, dir, { recursive: true });
  const target = join(work, "target");
  mkdirSync(target);
  git(target, "init", "--quiet", "-b", "main");
  writeFileSync(join(target, "Makefile"), "test:\n\t@test -f ok.txt\n");
  git(target, "add", "-A");
  git(target, "commit", "--quiet", "-m", "base");
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined && k !== "WERK_ROLE" && k !== "WERK_DEV" && !k.startsWith("npm_"))
      env[k] = v;
  }
  const script = join(work, "script.json");
  env.PATH = `${fakeBin}:${process.env.PATH}`;
  env.WERK_AGENT_SCRIPT = script;
  env.WERK_GIT_PAUSE_MS = "1";
  const c: Ctx = { work, dir, map: join(dir, ".werk"), target, script, env };
  roles(c, author);
  const t = werk(c, "target", target);
  if (t.code !== 0) throw new Error(`target: ${t.err}${t.out}`);
  const board = await openBoard(c.map);
  board.write([{ type: "ticket_planned", id: "app/1", title: "Thing ticket" }]);
  const tickets = join(c.map, "plans", "app", "tickets");
  mkdirSync(tickets, { recursive: true });
  writeFileSync(join(tickets, "01-thing.md"), TICKET);
  writeFileSync(
    join(c.map, "plans", "app", "spec.md"),
    "## User stories\n\n1. As a person, I want the thing\n",
  );
  const add = werk(
    c,
    "add",
    "a",
    "--title",
    "Thing",
    "--why",
    "w",
    "--status",
    "open",
    "--who",
    "you",
  );
  if (add.code !== 0) throw new Error(add.err + add.out);
  const acc = werk(c, "accept", "a", "--actor", "you");
  if (acc.code !== 0) throw new Error(acc.err + acc.out);
  return c;
}
async function built(): Promise<Ctx> {
  const c = await setup([authorReply({ steps: [{ text: STEP, cards: ["a"] }] })]);
  const r = werk(c, "build", "app/1");
  expect(r.code).toBe(0);
  return c;
}
const card = (id: string) => ({ id, title: "Thing", why: "w", body: "", rejected: [] });
const freshen = (c: Ctx) =>
  freshenSteps({ mapDir: c.map, ticketId: "app/1", card, run: "r1", baseEnv: c.env });

describe("24", () => {
  test("24.1 a build start stores held-out steps bound to card versions, outside the worktree", async () => {
    const c = await built();
    const author = launches(c).filter((l) => l.type === "launch" && l.role === "step-author");
    expect(author).toHaveLength(1);
    // no code: the author's folder is an empty temp folder, and it has no tools
    expect(author[0].args).toContain("--tools");
    const msg = launches(c).find((l) => l.type === "message" && l.role === "step-author");
    expect(msg.text).toContain("Make ok.txt exist");
    expect(msg.text).toContain("#a");
    expect(msg.text).not.toContain(c.target);
    const { steps } = stepsFile(c);
    expect(steps).toHaveLength(1);
    expect(steps[0].cards.a).toBeGreaterThan(0);
    expect(steps[0].text).toMatch(/^Given[\s\S]*When[\s\S]*Then/);
    expect(steps[0].text).not.toMatch(/selector|\.ts\b|function/i);
    // outside every builder worktree
    expect(c.map.startsWith(c.target)).toBe(false);
    const wt = git(c.target, "worktree", "list")
      .split("\n")
      .filter(Boolean)
      .map((l) => l.split(" ")[0]);
    for (const w of wt) expect(join(c.map, "steps").startsWith(w + "/")).toBe(false);
    expect(existsSync(join(c.target, "steps"))).toBe(false);
  });

  test("24.2 the builder's brief holds none of the step text but holds the decided cards", async () => {
    const c = await built();
    const msgs = launches(c).filter((l) => l.type === "message" && l.role === "builder");
    expect(msgs.length).toBeGreaterThan(0);
    for (const m of msgs) {
      expect(m.text).not.toContain("the user looks");
      expect(m.text).not.toContain("Then ok.txt shows");
      expect(m.text).toContain("Thing");
    }
  });

  test("24.3 a retitled source card sends its step back to the step author", async () => {
    const c = await built();
    const before = stepsFile(c).steps[0].cards.a;
    expect(werk(c, "retitle", "a", "Other thing").code).toBe(0);
    roles(c, [[], authorReply({ text: "Given the other thing\nWhen it opens\nThen it shows" })]);
    const file = await freshen(c);
    expect(file?.steps[0].text).toBe("Given the other thing\nWhen it opens\nThen it shows");
    expect(stepsFile(c).steps[0].cards.a).toBeGreaterThan(before);
    // the author dropping the step
    const d = await built();
    werk(d, "retitle", "a", "Other thing");
    roles(d, [[], authorReply({ drop: true })]);
    await freshen(d);
    expect(stepsFile(d).steps).toEqual([]);
  });

  test("24.4 an unanswering step author leaves only the stale step not run", async () => {
    const c = await setup([
      authorReply({
        steps: [
          { text: STEP, cards: ["a"] },
          { text: "Given b\nWhen c\nThen d", cards: ["b"] },
        ],
      }),
    ]);
    expect(werk(c, "add", "b", "--title", "Other", "--why", "w", "--status", "open", "--who", "you").code).toBe(0);
    expect(werk(c, "accept", "b", "--actor", "you").code).toBe(0);
    const tf = join(c.map, "plans", "app", "tickets", "01-thing.md");
    writeFileSync(tf, readFileSync(tf, "utf8").replace("cites: a", "cites: a, b"));
    expect(werk(c, "build", "app/1").code).toBe(0);
    expect(stepsFile(c).steps).toHaveLength(2);
    werk(c, "retitle", "a", "Other thing");
    roles(c, [[], []]);
    const file = await freshen(c);
    const [s1, s2] = file?.steps ?? [];
    expect(s1?.notRun).toBeString();
    expect(s2?.notRun).toBeUndefined();
    expect(stepsFile(c).steps[0]?.notRun).toBeString();
  });
});
