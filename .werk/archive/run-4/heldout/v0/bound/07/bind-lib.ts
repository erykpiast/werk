import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const CHECKOUT = resolve(import.meta.dir, "..");
export const MAIN = join(CHECKOUT, "server/cli/main.ts");

export async function werkAt(main: string, cwd: string, ...args: string[]) {
  const child = Bun.spawn(["bun", main, ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  return { out, err, code };
}
export const werk = (cwd: string, ...args: string[]) => werkAt(MAIN, cwd, ...args);

/** A project with a git repository and an empty map folder. */
export async function withMap<T>(body: (dir: string) => Promise<T>): Promise<T> {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "werk-bound-")));
  try {
    Bun.spawnSync(["git", "init", "--quiet"], { cwd: dir });
    mkdirSync(join(dir, ".werk"));
    return await body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
export const logPath = (dir: string) => join(dir, ".werk", "log.jsonl");
export const logLines = (dir: string) => readFileSync(logPath(dir), "utf8").split("\n").filter(Boolean);
export const appendRaw = (dir: string, text: string) => appendFileSync(logPath(dir), text);
