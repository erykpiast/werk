// v0/52 steps: a real werk server on scratch git projects, run from this checkout's own command line.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

const root = process.env.WERK_ROOT as string;
const scenario = process.argv[2] as string;
const main = `${root}/server/cli/main.ts`;
const scratch = mkdtempSync(join(tmpdir(), "t52-"));
const agentDir = mkdtempSync(join(tmpdir(), "t52-agent-"));
const env = {
  ...process.env,
  PATH: [`${root}/.werk-heldout/b-bin`, ...(process.env.PATH ?? "").split(delimiter)].join(delimiter),
  WERK_B_DIR: agentDir,
};
const check = (cond: unknown, msg: string) => {
  if (!cond) throw new Error(`FAIL: ${msg}`);
};
function folder(name: string, git = true): string {
  const parent = mkdtempSync(join(scratch, "p-"));
  const dir = join(parent, name);
  mkdirSync(dir);
  if (git) check(Bun.spawnSync(["git", "init", "-q"], { cwd: dir }).exitCode === 0, "git init");
  return dir;
}
function werk(cwd: string, ...argv: string[]) {
  const r = Bun.spawnSync([process.execPath, main, ...argv], { cwd, env });
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
}
async function waitFor<T>(probe: () => T | undefined | false, what: string, ms = 10000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = probe();
    if (v) return v;
    if (Date.now() > end) throw new Error(`FAIL: timed out waiting for ${what}`);
    await Bun.sleep(50);
  }
}
const lockOf = (dir: string) => join(dir, ".werk", "serve.lock");
async function start(dir: string) {
  const proc = Bun.spawn([process.execPath, main, "serve", "--port", "0"], { cwd: dir, stdout: "pipe", stderr: "pipe", env });
  const port = await waitFor(() => {
    if (!existsSync(lockOf(dir))) return undefined;
    return /"?port"?\D+(\d+)/.exec(readFileSync(lockOf(dir), "utf8"))?.[1];
  }, "the lock to name a port");
  return { proc, port: Number(port) };
}
async function stop(proc: Bun.Subprocess) {
  proc.kill("SIGTERM");
  await proc.exited;
}
function lines(out: string) {
  return out.split("\n").filter((l) => l !== "");
}
function expectRoots(dir: string, name: string) {
  for (const [id, title] of [["what", `What ${name} does`], ["how", `How ${name} is built`]] as const) {
    const shown = werk(dir, "show", id);
    check(shown.code === 0, `show ${id} exits 0: ${shown.err}`);
    const l = lines(shown.out);
    check(l[0] === `#${id} ${title}`, `title of ${id}: ${l[0]}`);
    if (scenario === "52.1") {
      check(l.some((x) => x === "status: decided"), `${id} decided: ${shown.out}`);
      check(!shown.out.includes("body:") && l.length === 4, `${id} has no body: ${shown.out}`);
    }
  }
}

let failure: unknown;
try {
  if (scenario === "52.1" || scenario === "52.2") {
    const name = scenario === "52.1" ? "shop" : "My App.v2";
    const dir = folder(name);
    const { proc } = await start(dir);
    await stop(proc);
    expectRoots(dir, name);
  } else if (scenario === "52.3") {
    const dir = folder("shop");
    const ignore = "node_modules\n*.log\n";
    writeFileSync(join(dir, ".gitignore"), ignore);
    Bun.spawnSync(["git", "add", ".gitignore"], { cwd: dir });
    Bun.spawnSync(["git", "-c", "user.email=a@b", "-c", "user.name=t", "commit", "-q", "-m", "ignore"], { cwd: dir });
    const { proc, port } = await start(dir);
    try {
      const html = await (await fetch(`http://127.0.0.1:${port}/`)).text();
      const token = /name="werk-token" content="([^"]+)"/.exec(html)?.[1] as string;
      check(token, "the page carries a token");
      const res = await fetch(`http://127.0.0.1:${port}/api/chat/send`, {
        method: "POST",
        headers: { "x-werk-token": token, "content-type": "application/json" },
        body: JSON.stringify({ text: "Hello", card: "what", turn: "t1" }),
      });
      check(res.ok, `chat send ok: ${res.status} ${await res.text()}`);
      const chatDir = join(dir, ".werk", "chat");
      await waitFor(() => existsSync(chatDir) && readdirSync(chatDir).some((f) => f.endsWith(".jsonl") && readFileSync(join(chatDir, f), "utf8").includes("Hello")), "the chat log");
      check(existsSync(lockOf(dir)), "the lock file exists while the server runs");
      const status = Bun.spawnSync(["git", "status", "--porcelain", "-uall"], { cwd: dir }).stdout.toString();
      const listed = lines(status).map((l) => l.slice(3));
      check(listed.includes(".werk/log.jsonl"), `status lists the log: ${status}`);
      check(listed.includes(".werk/.gitignore"), `status lists the map ignore file: ${status}`);
      check(!listed.some((p) => p.includes("chat")), `no chat log listed: ${status}`);
      check(!listed.some((p) => p.includes("serve.lock") || p.includes(".lock")), `no lock listed: ${status}`);
      check(!listed.includes(".gitignore"), `project ignore not changed: ${status}`);
      check(readFileSync(join(dir, ".gitignore"), "utf8") === ignore, "project ignore content unchanged");
    } finally {
      await stop(proc);
    }
  } else if (scenario === "52.4") {
    const dir = folder("shop");
    const r = werk(dir, "show", "what");
    check(r.code !== 0, "exit code is not 0");
    check(/no map/.test(r.err + r.out), `error says no map: ${r.err}${r.out}`);
    check(!existsSync(join(dir, ".werk")), "no map folder created");
  } else if (scenario === "52.5") {
    const dir = folder("shop");
    const { proc } = await start(dir);
    await stop(proc);
    const r = werk(dir, "show", "what/extra");
    check(r.code !== 0, "exit code is not 0");
    check(/no node what\/extra/.test(r.err + r.out), `not-found message: ${r.err}${r.out}`);
    const ok = werk(dir, "show", "what");
    check(lines(ok.out)[0] === "#what What shop does", `what still prints: ${ok.out}`);
  } else throw new Error(`unknown scenario ${scenario}`);
} catch (e) {
  failure = e;
}
rmSync(scratch, { recursive: true, force: true });
rmSync(agentDir, { recursive: true, force: true });
if (failure) {
  console.error(String(failure));
  process.exit(1);
}
console.log(`${scenario} ok`);
process.exit(0);
