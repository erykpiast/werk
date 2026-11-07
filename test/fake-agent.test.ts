import { afterEach, beforeEach, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const fake = join(import.meta.dirname, "fake-bin", "claude");
let dir: string;
let work: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "werk-fake-agent-"));
  work = join(dir, "work");
  mkdirSync(work);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const ev = (text: string) => ({ event: { type: "assistant", text } });
const user = (text: string) =>
  `${JSON.stringify({ type: "user", message: { role: "user", content: text } })}\n`;

function script(roles: unknown): string {
  const path = join(dir, "script.json");
  writeFileSync(path, JSON.stringify({ roles }));
  return path;
}

async function launch(path: string, role: string, input: string, args: string[] = []) {
  const proc = Bun.spawn([fake, ...args], {
    cwd: work,
    env: { ...process.env, WERK_AGENT_SCRIPT: path, WERK_AGENT_ROLE: role },
    stdin: new Blob([input]),
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  const lines = out
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l));
  return { lines, err, code };
}

const records = (path: string) =>
  readFileSync(`${path}.launches.jsonl`, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l));

test("a chat launch plays one reply per message and exits when its input closes", async () => {
  const path = script({ chat: { replies: [[ev("one")], [ev("two")]] } });
  const run = await launch(path, "chat", user("a") + user("b"));
  expect(run.lines.map((l) => l.text)).toEqual(["one", "two"]);
  expect(run.code).toBe(0);
});

test("a chat message with no reply left fails and names the number of replies", async () => {
  const path = script({ chat: { replies: [[ev("one")]] } });
  const run = await launch(path, "chat", user("a") + user("b"));
  expect(run.code).toBe(1);
  expect(run.err).toContain("1 replies");
});

test("a one-shot role plays reply one, then reply two, then a third launch fails", async () => {
  const path = script({ build: { replies: [[ev("one")], [ev("two")]], exit: 3 } });
  const first = await launch(path, "build", user("go"));
  const second = await launch(path, "build", user("go"));
  const third = await launch(path, "build", user("go"));
  expect(first.lines[0].text).toBe("one");
  expect(first.code).toBe(3);
  expect(second.lines[0].text).toBe("two");
  expect(third.code).toBe(1);
  expect(third.err).toContain("2 replies");
});

test("an ask prints a request, and an answer prints a tool result, an error for a denial", async () => {
  const path = script({
    build: { replies: [[{ ask: { id: "a1" } }, { ask: { id: "a2" } }, ev("after")]] },
  });
  const answer = (id: string, behavior: string) =>
    `${JSON.stringify({ type: "control_response", response: { request_id: id, response: { behavior } } })}\n`;
  const run = await launch(
    path,
    "build",
    user("go") + answer("a1", "allow") + answer("a2", "deny"),
  );
  expect(run.lines[0].type).toBe("control_request");
  expect(run.lines[2].text).toBe("after");
  const results = run.lines.filter((l) => l.type === "user").map((l) => l.message.content[0]);
  expect(results.map((r) => [r.tool_use_id, r.is_error])).toEqual([
    ["a1", false],
    ["a2", true],
  ]);
  expect(run.code).toBe(0);
});

test("an ask still open when the input closes settles as denied", async () => {
  const path = script({ chat: { replies: [[{ ask: { id: "a1" } }]] } });
  const run = await launch(path, "chat", user("a"));
  const last = run.lines.at(-1).message.content[0];
  expect([last.tool_use_id, last.is_error]).toEqual(["a1", true]);
});

test("an ask followed by a crash exits with no result line for the ask", async () => {
  const path = script({ chat: { replies: [[{ ask: { id: "a1" } }, { crash: true }]] } });
  const run = await launch(path, "chat", user("a"));
  expect(run.code).toBe(1);
  expect(run.lines.map((l) => l.type)).toEqual(["control_request"]);
});

test("an edit writes a file inside the start folder", async () => {
  const path = script({ chat: { replies: [[{ edit: { path: "sub/f.txt", content: "hi" } }]] } });
  const run = await launch(path, "chat", user("a"));
  expect(run.code).toBe(0);
  expect(readFileSync(join(work, "sub", "f.txt"), "utf8")).toBe("hi");
});

test("an edit that leaves the start folder through a link fails the launch and writes nothing", async () => {
  const outside = join(dir, "outside");
  mkdirSync(outside);
  symlinkSync(outside, join(work, "link"));
  const path = script({
    chat: {
      replies: [
        [
          { edit: { path: "ok.txt", content: "x" } },
          { edit: { path: "link/evil.txt", content: "x" } },
        ],
      ],
    },
  });
  const run = await launch(path, "chat", user("a"));
  expect(run.code).toBe(1);
  expect(run.err).toContain("outside");
  expect(existsSync(join(outside, "evil.txt"))).toBe(false);
  expect(existsSync(join(work, "ok.txt"))).toBe(false);
});

test("an edit with a path that goes up out of the folder fails the launch", async () => {
  const path = script({ chat: { replies: [[{ edit: { path: "../evil.txt", content: "x" } }]] } });
  const run = await launch(path, "chat", user("a"));
  expect(run.code).toBe(1);
  expect(existsSync(join(dir, "evil.txt"))).toBe(false);
});

test("a role the script does not hold fails and names it", async () => {
  const path = script({ chat: { replies: [] } });
  const run = await launch(path, "other", user("a"));
  expect(run.code).toBe(1);
  expect(run.err).toContain("other");
});

test("each launch's arguments, role and messages are in the launch record", async () => {
  const path = script({ chat: { replies: [[ev("one")], [ev("two")]] } });
  await launch(path, "chat", user("first") + user("second"), ["--print", "--x"]);
  const rec = records(path);
  expect(rec[0]).toMatchObject({ type: "launch", role: "chat", args: ["--print", "--x"] });
  expect(rec.filter((r) => r.type === "message").map((r) => r.text)).toEqual(["first", "second"]);
});
