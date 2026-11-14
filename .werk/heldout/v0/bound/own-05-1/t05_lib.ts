import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export const root = process.cwd();
const agent = join(root, "test/fake-bin/claude");

export function project(): string {
  const base = process.env.WERK_BASE;
  if (!base) throw new Error("WERK_BASE is not set");
  const dir = mkdtempSync(join(tmpdir(), "t05-"));
  cpSync(base, dir, { recursive: true, verbatimSymlinks: true });
  return dir;
}

export function writeScript(dir: string, roles: unknown): string {
  const p = join(dir, "agent-script.json");
  writeFileSync(p, JSON.stringify({ roles }));
  return p;
}

export const user = (t: string) => `${JSON.stringify({ type: "user", message: { role: "user", content: t } })}\n`;
export const ev = (t: string) => ({ event: { type: "assistant", message: { role: "assistant", content: [{ type: "text", text: t }] } } });

export function start(dir: string, script: string, role: string, args: string[] = [], stdin: "pipe" | Blob = "pipe") {
  const env = { PATH: process.env.PATH ?? "", HOME: dir, WERK_AGENT_SCRIPT: script, WERK_AGENT_ROLE: role };
  return Bun.spawn(["bun", agent, ...args], { cwd: dir, env, stdin, stdout: "pipe", stderr: "pipe" });
}

export async function run(dir: string, script: string, role: string, input: string, args: string[] = []) {
  const p = start(dir, script, role, args, new Blob([input]));
  const [out, err] = [await new Response(p.stdout).text(), await new Response(p.stderr).text()];
  const code = await p.exited;
  return { out, err, code, lines: out.split("\n").filter(Boolean).map((l) => JSON.parse(l)) };
}

export function record(script: string): any[] {
  return readFileSync(`${script}.launches.jsonl`, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
}

export function check(cond: unknown, msg: string) {
  if (!cond) { console.error(`FAIL: ${msg}`); process.exit(1); }
}
export const texts = (lines: any[]) => lines.filter((l) => l.type === "assistant").map((l) => l.message.content[0].text);
export { existsSync, mkdirSync, symlinkSync, appendFileSync, resolve, join, writeFileSync };
