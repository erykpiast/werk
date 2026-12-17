// v0/53 steps: the launch of the chat agent and of the reviewer, on a copy of the base project. A real server and
// this checkout's command line start a recording agent (t53-bin/claude) that writes down its arguments and environment.
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { chromium } from "@playwright/test";
import { buildLaunchConfig } from "../server/agent/launch-config";
import {
  check,
  post,
  type Rec,
  records,
  type Server,
  scratch,
  startServer,
  until,
  werkRun,
  work,
  writeScript,
} from "./b_common";

const root = process.env.WERK_ROOT as string;
const scenario = process.argv[2] as string;
const dir = scratch("werk-t53-");
const script = join(dir, "script.json");
const env: Record<string, string> = {};
for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v;
env.PATH = [`${root}/.werk-heldout/t53-bin`, ...(process.env.PATH ?? "").split(delimiter)].join(
  delimiter,
);
env.WERK_AGENT_SCRIPT = script;
const baseEnvNames = new Set(Object.keys(env));

const ok = (...args: string[]): string => {
  const r = werkRun(env, work, ...args);
  if (r.code !== 0)
    throw new Error(`FAIL: werk ${args.join(" ")} exit ${r.code}: ${r.out}${r.err}`);
  return r.out;
};
const TITLE = "Tests run against a real database";
const SONNET = "claude-sonnet-5-5";
const OPUS = "claude-opus-5-5";

function decide(id: string, who = "me") {
  ok("who", id, who);
  ok(
    "add",
    `${id}:opt0`,
    "--kind",
    "option",
    "--title",
    `Other way of ${id}`,
    "--why_not",
    "Weighed and lost.",
  );
  ok("link", `${id}:opt0`, id, "--type", "alternative_to");
  ok("accept", `${id}:opt0`, "--actor", "you");
  ok("kill", id, "--form", "manual", "--text", "a test");
  ok("status", id, "decided");
}
function card(id: string, title: string, parent = "what") {
  ok(
    "add",
    id,
    "--title",
    title,
    "--why",
    `Why of ${id}.`,
    "--body",
    `Body of ${id}.`,
    "--parent",
    parent,
  );
  ok("accept", id, "--actor", "you");
}
function buildRule() {
  card("real-db", TITLE, "how");
  decide("real-db");
}
/** Basis b decided by the person, card c decided on it, a pending amend on b. */
function amendMap() {
  card("b", "Basis B");
  decide("b", "you");
  card("c", "Card C");
  ok("link", "c", "b", "--type", "depends_on", "--why", "c takes from b");
  decide("c");
  ok("propose", "b", "--who", "me", "--why", "The seller decides.");
}
const launches = () => records(script).filter((r) => r.type === "launch");
const flag = (r: Rec, name: string): string | undefined => {
  const a = r.args as string[];
  const at = a.indexOf(name);
  return at >= 0 ? a[at + 1] : undefined;
};
const fullEnvs = (): { role: string; env: Record<string, string> }[] => {
  const p = `${script}.fullenv.jsonl`;
  return existsSync(p)
    ? readFileSync(p, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((l) => JSON.parse(l))
    : [];
};
async function tokenOf(base: string): Promise<string> {
  for (const path of ["/map/what", "/v/map/what"]) {
    const m = /<meta name="werk-token" content="([^"]+)"/.exec(
      await (await fetch(`${base}${path}`)).text(),
    );
    if (m) return m[1] as string;
  }
  throw new Error("the page holds no token");
}
let server: Server | undefined;
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
async function boot(): Promise<{ base: string; token: string }> {
  server = await startServer(env);
  return { base: server.base, token: await tokenOf(server.base) };
}
async function chatLaunch(base: string, token: string): Promise<Rec> {
  const res = await post(base, token, "/api/chat/send", {
    text: "Hello",
    card: "what",
    turn: "t1",
  });
  check(res.status === 200, `send: ${res.status} ${await res.text()}`);
  await until(() => launches().some((l) => l.role === "chat"), "the chat agent launch");
  return launches().find((l) => l.role === "chat") as Rec;
}
const idle = { replies: [[{ run: { command: "true" } }]] };
const settings = (base: string, token: string, model: string, advisor: string) =>
  post(base, token, "/api/chat/settings", { model, advisor });
/** The project's own copy of the shipped files is removed: a project that holds none gets the text and the subagents. */
function noCopies() {
  rmSync(join(work, "server/agent/instructions.md"), { force: true });
  rmSync(join(work, ".claude/agents"), { recursive: true, force: true });
}
const reviewerCheck = (l: Rec, prompt: string) => {
  check(flag(l, "--model") === SONNET, `reviewer model: ${flag(l, "--model")}`);
  check(flag(l, "--effort") === "high", `reviewer effort: ${flag(l, "--effort")}`);
  const advisor = JSON.parse(flag(l, "--settings") ?? "{}").advisorModel;
  check(advisor === OPUS, `reviewer advisor: ${advisor}`);
  check(prompt.includes("#c"), `the prompt names the marked card: ${prompt}`);
};

let failure: unknown;
try {
  if (scenario === "53.1") {
    cpSync(join(root, "server/agent/instructions.md"), join(work, "server/agent/instructions.md"));
    buildRule();
    writeScript(script, { chat: idle });
    const { base, token } = await boot();
    const l = await chatLaunch(base, token);
    check(
      flag(l, "--agents") === undefined,
      `subagent definitions carried: ${flag(l, "--agents")}`,
    );
    const appended = flag(l, "--append-system-prompt") ?? "";
    check(!appended.includes("Working with the decision map"), `the instruction text was appended`);
    check(appended.includes(TITLE), `the build-rule title is not listed: ${appended}`);
  } else if (scenario === "53.2") {
    const path = join(work, "server/agent/instructions.md");
    const text = readFileSync(join(root, "server/agent/instructions.md"), "utf8");
    rmSync(path, { force: true });
    writeFileSync(path, `${text}x`);
    rmSync(join(work, ".claude/agents"), { recursive: true, force: true });
    buildRule();
    writeScript(script, { chat: idle });
    const { base, token } = await boot();
    const l = await chatLaunch(base, token);
    const appended = flag(l, "--append-system-prompt") ?? "";
    check(appended.includes(text.trim()), "the instruction text is not appended");
    check(appended.includes(TITLE), "the build-rule title is not listed");
    const agents = JSON.parse(flag(l, "--agents") ?? "{}");
    const names = Object.keys(agents).sort();
    check(
      JSON.stringify(names) === JSON.stringify(["options-builder", "test-scope"]),
      `subagents carried: ${JSON.stringify(names)}`,
    );
  } else if (scenario === "53.3") {
    noCopies();
    amendMap();
    writeScript(script, { chat: idle, reviewer: idle });
    const { base, token } = await boot();
    const set = await settings(base, token, OPUS, "");
    check(set.status === 200, `switch to Opus: ${set.status} ${await set.text()}`);
    const started = Date.now();
    const r = werkRun(env, work, "accept", "b", "--actor", "you");
    check(r.code === 0, `accept exit ${r.code}: ${r.out}${r.err}`);
    check(Date.now() - started < 8000, "the accept waited");
    await until(() => launches().some((l) => l.role === "reviewer"), "the reviewer launch");
    await until(
      () => records(script).some((x) => x.type === "message" && x.role === "reviewer"),
      "the reviewer prompt",
    );
    const l = launches().find((x) => x.role === "reviewer") as Rec;
    const prompt =
      (records(script).find((x) => x.type === "message" && x.role === "reviewer")
        ?.text as string) ?? "";
    reviewerCheck(l, prompt);
    const appended = flag(l, "--append-system-prompt") ?? "";
    check(
      appended.includes(readFileSync(join(root, "server/agent/instructions.md"), "utf8").trim()),
      "the instruction text does not follow the prompt",
    );
  } else if (scenario === "53.4") {
    amendMap();
    writeScript(script, { chat: idle, reviewer: idle });
    const { base, token } = await boot();
    const set = await settings(base, token, `${SONNET}[1m]`, OPUS);
    check(set.status === 200, `chat on Sonnet: ${set.status} ${await set.text()}`);
    browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
    await page.goto(`${base}/map/b`);
    await page.locator('[data-view="card"][data-card="b"]').waitFor({ timeout: 10000 });
    const started = Date.now();
    await page.locator('[data-action="accept"]').click();
    await until(
      async () => (await page.locator('[data-action="accept"]').count()) === 0,
      "the page to answer",
      5000,
    );
    check(Date.now() - started < 5000, "the page waited");
    await until(() => launches().some((l) => l.role === "reviewer"), "the reviewer launch");
    await until(
      () => records(script).some((x) => x.type === "message" && x.role === "reviewer"),
      "the reviewer prompt",
    );
    const l = launches().find((x) => x.role === "reviewer") as Rec;
    const prompt =
      (records(script).find((x) => x.type === "message" && x.role === "reviewer")
        ?.text as string) ?? "";
    reviewerCheck(l, prompt);
  } else if (scenario === "53.5") {
    noCopies();
    amendMap();
    writeScript(script, { chat: idle, reviewer: idle });
    const { base, token } = await boot();
    await chatLaunch(base, token);
    check(werkRun(env, work, "accept", "b", "--actor", "you").code === 0, "accept");
    await until(() => launches().some((l) => l.role === "reviewer"), "the reviewer launch");
    // A build pass has no launcher of its own in this checkout: it starts from the shared launch configuration.
    const build = buildLaunchConfig({ role: "build", baseEnv: { HOME: "/h", PATH: "/usr/bin" } });
    const roles: { role: string; added: string[]; marked: string | undefined }[] = [];
    for (const e of fullEnvs()) {
      roles.push({
        role: e.role,
        added: Object.keys(e.env).filter((n) => !baseEnvNames.has(n)),
        marked: e.env.WERK_AGENT_ROLE,
      });
    }
    roles.push({
      role: "build",
      added: Object.keys(build.env).filter((n) => !["HOME", "PATH"].includes(n)),
      marked: build.env.WERK_AGENT_ROLE,
    });
    for (const want of ["chat", "reviewer", "build"]) {
      const r = roles.find((x) => x.role === want);
      check(r, `no launch of role ${want}`);
      check(
        r?.added.length
          ? r.added.every(
              (n) => n.startsWith("WERK_") || /^(ANTHROPIC_|CLAUDE_|CLAUDECODE|NODE_)/.test(n),
            )
          : true,
        `${want}: settings added by werk: ${r?.added}`,
      );
      check(
        r?.added.some((n) => n.startsWith("WERK_")) && r?.marked === want,
        `${want}: no WERK_ role setting: ${JSON.stringify(r)}`,
      );
    }
  } else throw new Error(`unknown scenario ${scenario}`);
} catch (e) {
  failure = e;
}
await browser?.close();
await server?.stop();
rmSync(dir, { recursive: true, force: true });
if (failure) {
  console.log(String((failure as Error).stack ?? failure));
  process.exit(1);
}
console.log(`ok ${scenario}`);
process.exit(0);
