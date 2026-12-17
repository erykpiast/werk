// Held-out steps 20.1 to 20.4 of v0/20: a real server of this checkout on a copy of the base project, with a
// scripted chat agent (s20-bin/claude) first on the program search list. Usage: bun s20.ts <20.1|20.2|20.3|20.4>
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";

const here = import.meta.dir;
const root = resolve(here, "..");
const scenario = process.argv[2] as string;
const base = process.env.WERK_BASE as string;
if (!base) throw new Error("WERK_BASE is not set");
const scratch = realpathSync(mkdtempSync(join(tmpdir(), "s20-")));
const cleanups: (() => Promise<void> | void)[] = [() => rmSync(scratch, { recursive: true, force: true })];

const check = (cond: unknown, msg: string): void => {
  if (!cond) throw new Error(`FAIL: ${msg}`);
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(done: () => boolean | Promise<boolean>, what: string, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await done()) return;
    await sleep(50);
  }
  throw new Error(`FAIL: timed out waiting for ${what}`);
}

type Layout = { checkout: string; tsconfig: string };
const real: Layout = { checkout: root, tsconfig: join(here, "tsconfig.run.json") };

/** A copy of the checkout whose server code may be edited. The @werk imports resolve into the copy. */
function copyCheckout(): Layout {
  const dir = join(scratch, "checkout");
  mkdirSync(dir);
  const r = Bun.spawnSync(["rsync", "-a", "--exclude", ".git", "--exclude", "node_modules", "--exclude", ".werk-heldout", `${root}/`, `${dir}/`]);
  check(r.exitCode === 0, `copy of the checkout: ${r.stderr.toString()}`);
  Bun.spawnSync(["ln", "-s", join(root, "node_modules"), join(dir, "node_modules")]);
  mkdirSync(join(dir, ".werk-heldout"));
  const tsconfig = join(dir, ".werk-heldout", "tsconfig.run.json");
  writeFileSync(tsconfig, readFileSync(join(here, "tsconfig.run.json"), "utf8").replaceAll('"./deps', `"${here}/deps`));
  return { checkout: dir, tsconfig };
}

const cli = (l: Layout) => join(l.checkout, "core/program/src/cli.ts");

/** The environment of every process of a scenario: the scripted agent (and a decoy werk) first, an empty home folder. */
function envOf(l: Layout, S20_DIR: string, decoy?: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v === undefined) continue;
    if (/^(WERK_|CLAUDE|ANTHROPIC_|GIT_)/.test(k) && k !== "WERK_PORT_FIRST" && k !== "WERK_PORT_LAST") continue;
    env[k] = v;
  }
  const home = join(scratch, "home");
  mkdirSync(home, { recursive: true });
  env.HOME = home;
  const rest = (process.env.PATH ?? "").split(delimiter).filter((p) => p !== "");
  env.PATH = [join(here, "s20-bin"), ...(decoy ? [decoy] : []), ...rest].join(delimiter);
  env.BUN_OPTIONS = `--tsconfig-override=${l.tsconfig}`;
  env.S20_DIR = S20_DIR;
  return env;
}

/** A fresh copy of the base project. */
function project(): string {
  const dir = join(scratch, "project");
  mkdirSync(dir);
  cpSync(base, dir, { recursive: true });
  // Any server of the project stops with the scenario, also one that a werk call started.
  cleanups.unshift(() => {
    try {
      const pid = (JSON.parse(readFileSync(join(dir, ".werk", "core.json"), "utf8")) as { pid?: number }).pid;
      if (pid) process.kill(pid, "SIGTERM");
    } catch {}
  });
  return dir;
}

function werk(l: Layout, env: Record<string, string>, cwd: string, ...args: string[]) {
  const r = Bun.spawnSync([process.execPath, cli(l), ...args], { cwd, env });
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
}
const ok = (l: Layout, env: Record<string, string>, cwd: string, ...args: string[]): string => {
  const r = werk(l, env, cwd, ...args);
  check(r.code === 0, `werk ${args.join(" ")} exit ${r.code}: ${r.out}${r.err}`);
  return r.out;
};

/** A decided card: a real card, who decides, an option weighed, a kill criterion. */
function decided(l: Layout, env: Record<string, string>, cwd: string, id: string, title: string, parent: string) {
  const w = (...a: string[]) => ok(l, env, cwd, ...a);
  w("add", id, "--title", title, "--why", `The reason of ${id}.`, "--parent", parent, "--status", "open", "--who", "me");
  w("accept", id, "--actor", "you");
  w("add", `${id}:opt0`, "--kind", "option", "--title", `Another way of ${id}`, "--why_not", "It was weighed and lost.");
  w("link", `${id}:opt0`, id, "--type", "alternative_to");
  w("accept", `${id}:opt0`, "--actor", "you");
  w("kill", id, "--form", "revisit", "--text", "revisit at any time");
  w("status", id, "decided");
}
function open(l: Layout, env: Record<string, string>, cwd: string, id: string, title: string, parent: string) {
  ok(l, env, cwd, "add", id, "--title", title, "--why", `The reason of ${id}.`, "--parent", parent, "--status", "open", "--who", "me");
  ok(l, env, cwd, "accept", id, "--actor", "you");
}

/** Waits until the server of a project names its port and answers; starts `werk serve` when none runs. */
async function serve(l: Layout, env: Record<string, string>, cwd: string): Promise<string> {
  const info = join(cwd, ".werk", "core.json");
  const read = (): { port?: number; pid?: number } => {
    try {
      const d = JSON.parse(readFileSync(info, "utf8")) as { port?: number; pid?: number };
      if (d.pid) process.kill(d.pid, 0);
      return d;
    } catch {
      return {};
    }
  };
  // A werk call on a project starts the project's server when none runs, so the setup calls may have started it already.
  if (read().port === undefined) {
    const proc = Bun.spawn([process.execPath, cli(l), "serve", "--quiet"], { cwd, env, stdout: "ignore", stderr: process.env.S20_DEBUG ? "inherit" : "ignore" });
    cleanups.unshift(async () => {
      proc.kill("SIGTERM");
      await Promise.race([proc.exited, sleep(5000)]);
      try { proc.kill("SIGKILL"); } catch {}
    });
  }
  await until(() => typeof read().port === "number", "the server to name its port");
  const url = `http://127.0.0.1:${read().port}`;
  await until(async () => {
    try {
      const r = await fetch(`${url}/`);
      if (process.env.S20_DEBUG) console.error("fetch", url, r.status);
      return r.ok;
    } catch (e) {
      if (process.env.S20_DEBUG) console.error("fetch error", url, String(e));
      return false;
    }
  }, "the server to answer");
  return url;
}

/** The person opens the chat page and sends a message: the page's own token, then the chat send call. */
async function sendMessage(url: string, message: string, card?: string) {
  const html = await (await fetch(`${url}/`)).text();
  const token = /<meta name="werk-token" content="([A-Za-z0-9]+)"/.exec(html)?.[1];
  check(token, "the served page holds no token");
  const res = await fetch(`${url}/api/chat.send`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-werk-token": token as string },
    body: JSON.stringify({ message, ...(card ? { card } : {}) }),
  });
  const body = (await res.json()) as { ok: boolean; error?: string };
  check(res.ok && body.ok, `chat.send: ${res.status} ${JSON.stringify(body)}`);
}

type Rec = Record<string, any>;
const records = (dir: string): Rec[] => {
  const file = join(dir, "rec.jsonl");
  return existsSync(file) ? readFileSync(file, "utf8").split("\n").filter((l) => l.trim() !== "").map((l) => JSON.parse(l) as Rec) : [];
};
const flag = (args: string[], name: string) => {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
};
async function firstLaunch(dir: string): Promise<{ args: string[]; prompt: string | undefined; agents: Record<string, unknown> }> {
  await until(() => records(dir).some((r) => r.type === "launch") && records(dir).some((r) => r.type === "message"), "the chat agent to start and get the message");
  const launch = records(dir).find((r) => r.type === "launch") as Rec;
  const args = launch.args as string[];
  return { args, prompt: flag(args, "--append-system-prompt"), agents: JSON.parse(flag(args, "--agents") ?? "{}") };
}

const INSTRUCTIONS = readFileSync(join(root, "core/program/agents/instructions.md"), "utf8");
const SHIPPED_PATH = "core/program/agents/instructions.md";

async function main() {
  const dir = join(scratch, "rec");
  mkdirSync(dir);
  const env = envOf(real, dir);
  const cwd = project();
  const w = real;

  if (scenario === "20.1") {
    check(!existsSync(join(cwd, SHIPPED_PATH)), "setup: the project holds a file at the shipped path");
    decided(w, env, cwd, "db", "Tests run against a real database", "how");
    // A decided card needs a decided parent, so the log card is decided first and reopened after.
    decided(w, env, cwd, "logs", "Use one log per service", "how");
    decided(w, env, cwd, "json", "Each log line is JSON", "logs");
    ok(w, env, cwd, "reopen", "logs", "--reason", "postponed", "--why", "The split of logs is not settled.");
    check(/status: open/.test(ok(w, env, cwd, "show", "logs")), "setup: the log card is not open");
    check(/status: decided/.test(ok(w, env, cwd, "show", "json")), "setup: the JSON card is not decided");
    const url = await serve(w, env, cwd);
    await sendMessage(url, "hello");
    const { args, prompt, agents } = await firstLaunch(dir);
    check(prompt !== undefined, `no appended system prompt: ${JSON.stringify(args)}`);
    check(!args.includes("--system-prompt") && !args.includes("--system-prompt-file"), "the agent's own system prompt is replaced, not extended");
    check(prompt?.startsWith(INSTRUCTIONS.trim()), `the appended text does not start with the werk agent instructions: ${prompt?.slice(0, 200)}`);
    check(prompt?.includes("Tests run against a real database"), `the record lacks the decided rule: ${prompt?.slice(-500)}`);
    check(prompt?.includes("Each log line is JSON"), `the record lacks the decided rule below an open one: ${prompt?.slice(-500)}`);
    check(!prompt?.includes("Use one log per service"), "the record lists the open build rule");
    check("test-scope" in agents, `the test-scope subagent is not handed to the agent: ${JSON.stringify(Object.keys(agents))}`);
    check(/^---\n[\s\S]*?\n---/.test(INSTRUCTIONS) === false, "the instruction text has a header");
    for (const [what, re] of [["a prototype command", /prototype/i], ["a plan-stage operation", /\bwerk plan\b|\bplan[- ]stage\b/i]] as const) {
      check(!re.test(INSTRUCTIONS), `the instruction text names ${what}`);
    }
    // Every command of the text starts with the word werk: each line of a bash block, and each inline span that opens with a werk verb.
    const verbs = ["accept", "add", "convos", "discard", "edit", "inbox", "kill", "kill-state", "link", "move", "propose", "quote", "recall", "rederive", "remove", "removed", "reopen", "restore", "retitle", "say", "search", "serve", "show", "stale", "status", "target", "ticket", "unlink"];
    const lines = [...INSTRUCTIONS.matchAll(/```bash\n([\s\S]*?)```/g)].flatMap((m) => (m[1] as string).split("\n")).filter((l) => l.trim() !== "");
    check(lines.length > 0, "the instruction text has no command block");
    for (const line of lines) check(/^werk(\s|$)/.test(line), `a command does not start with werk: ${line}`);
    const spans = [...INSTRUCTIONS.matchAll(/`([^`\n]+)`/g)].map((m) => m[1] as string);
    for (const span of spans) {
      const first = span.split(/\s+/)[0] as string;
      if (/\s/.test(span.trim()) && verbs.includes(first)) throw new Error(`FAIL: a command in the text does not start with werk: ${span}`);
    }
    check(spans.some((s) => /^werk\s/.test(s)), "the instruction text names no werk command");
  } else if (scenario === "20.2") {
    mkdirSync(join(cwd, "core/program/agents"), { recursive: true });
    writeFileSync(join(cwd, SHIPPED_PATH), INSTRUCTIONS);
    check(readFileSync(join(cwd, SHIPPED_PATH), "utf8") === INSTRUCTIONS, "setup: the project copy is not byte-equal");
    decided(w, env, cwd, "db", "Tests run against a real database", "how");
    const url = await serve(w, env, cwd);
    await sendMessage(url, "hello");
    const { args, prompt, agents } = await firstLaunch(dir);
    const full = args.join("\n");
    const marker = INSTRUCTIONS.trim().split("\n")[0] as string;
    const count = (full.split(marker).length - 1);
    check(count === 0, `the launch record shows the instruction text ${count} times, and the project's own copy is the one instance: the launch must not add it again`);
    check(prompt?.includes("Tests run against a real database"), `the record lacks the build-rule title: ${prompt}`);
    check(Object.keys(agents).length === 0 && !("test-scope" in agents), `the record shows a subagent: ${JSON.stringify(Object.keys(agents))}`);
    check(args.filter((a) => a === "--append-system-prompt").length === 1, "more than one appended prompt");
  } else if (scenario === "20.3") {
    open(w, env, cwd, "rule", "An open build rule", "how");
    const url = await serve(w, env, cwd);
    await sendMessage(url, "hello");
    const { args, prompt } = await firstLaunch(dir);
    check(prompt?.startsWith(INSTRUCTIONS.trim()), `the record lacks the werk agent instructions: ${prompt?.slice(0, 200)}`);
    check(!/Build rules of this project/i.test(prompt ?? ""), "the record holds a build-rule section");
    check(!/^- #/m.test(prompt ?? ""), "the record holds a list of titles");
    check(!args.join("\n").includes("An open build rule"), "the record lists the open card");
  } else if (scenario === "20.4") {
    // The server runs from a copy of the checkout, so the test may edit the code that it runs.
    const copy = copyCheckout();
    const cenv = envOf(copy, dir);
    const old = join(scratch, "global");
    mkdirSync(old);
    writeFileSync(join(old, "werk"), `#!/bin/sh\necho DECOY-OLD-WERK\necho called >> ${scratch}/decoy.log\nexit 3\n`);
    chmodSync(join(old, "werk"), 0o755);
    cenv.PATH = [join(here, "s20-bin"), old, ...(process.env.PATH ?? "").split(delimiter)].join(delimiter);
    const termPath = cenv.PATH;
    writeFileSync(join(dir, "runs.json"), JSON.stringify([["command -v werk", "werk show what"], ["werk show what"]]));
    const url = await serve(copy, cenv, cwd);
    await sendMessage(url, "show the card");
    const runs = () => records(dir).filter((r) => r.type === "run");
    await until(() => runs().length >= 2, "the first werk calls of the agent");
    const launch = records(dir).find((r) => r.type === "launch") as Rec;
    const first = String(launch.path).split(delimiter)[0] as string;
    const found = String((runs()[0] as Rec).out).trim();
    check(first !== "" && first !== old, `first folder of the agent's search list: ${first}`);
    check(first.startsWith(realpathSync(cwd)) || first.startsWith(cwd), `the launcher folder is not placed by werk in the project: ${first}`);
    check(realpathSync(found) === realpathSync(join(first, "werk")), `the werk that the agent finds is not the launcher: ${found}`);
    check(existsSync(join(first, "werk")), "the launcher folder holds no werk");
    const shown = runs()[1] as Rec;
    check(shown.code === 0 && /^#what /.test(String(shown.out)), `the agent's werk show: ${JSON.stringify(shown)}`);
    check(!String(shown.out).includes("DECOY"), "the older werk answered");
    check(!existsSync(join(scratch, "decoy.log")), "the older werk ran");
    check(!String(shown.out).includes("EDITED-SHOW"), "setup: the code is edited before the edit");
    await until(async () => {
      const t = await (await fetch(`${url}/api/chat.read`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).json();
      return (t as any).ok && (t as any).result.turns.length === 0;
    }, "the first turn to end");
    // The person edits the checkout.
    const file = join(copy.checkout, "core/program/src/verbs/show.ts");
    const src = readFileSync(file, "utf8");
    const needle = "ctx.out(formatWarnings(warnings)";
    check(src.includes(needle), "the show verb changed shape: the edit does not apply");
    writeFileSync(file, src.replace(needle, "ctx.out('EDITED-SHOW\\n' + formatWarnings(warnings)"));
    await sendMessage(url, "show it again");
    await until(() => runs().length >= 3, "the second werk call of the agent");
    const second = runs()[2] as Rec;
    check(String(second.out).includes("EDITED-SHOW"), `the agent's next werk call did not run the edited code: ${JSON.stringify(second)}`);
    check(!existsSync(join(scratch, "decoy.log")), "the older werk ran");
    // The person's own terminal still finds the older werk, not the launcher.
    const term = Bun.spawnSync(["sh", "-c", "command -v werk"], { env: { ...cenv, PATH: termPath }, cwd });
    check(term.stdout.toString().trim() === join(old, "werk"), `the person's terminal finds ${term.stdout.toString().trim()}`);
    check(!String(termPath).includes(first), "the person's search list holds the launcher folder");
    check(!(process.env.PATH ?? "").includes(first), "the launcher folder is on the test's own search list");
  } else {
    throw new Error(`unknown scenario ${scenario}`);
  }
}

let failure: unknown;
try {
  await main();
} catch (error) {
  failure = error;
}
for (const c of cleanups) await c();
if (failure) {
  console.error((failure as Error).message ?? failure);
  process.exit(1);
}
console.log("ok");
process.exit(0);
