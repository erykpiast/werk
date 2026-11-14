import { expect, test } from "bun:test";
import { MAIN, withMap } from "./bind-lib.ts";

const PORT = 41000 + Math.floor(Math.random() * 2000);
const serve = (cwd: string) => Bun.spawn(["bun", MAIN, "serve", "--port", String(PORT)], { cwd, stdout: "pipe", stderr: "pipe" });
const answers = () => fetch(`http://127.0.0.1:${PORT}/api/ping`).then((r) => r.ok, () => false);
async function until(fn: () => Promise<boolean>, ms: number) {
  for (const end = Date.now() + ms; Date.now() < end; ) {
    if (await fn()) return true;
    await Bun.sleep(50);
  }
  return false;
}

test("12.5 a second serve is refused and stopping the parent stops the server", () =>
  withMap(async (dir) => {
    const first = serve(dir);
    try {
      expect(await until(answers, 15000)).toBe(true);
      const ping = (await (await fetch(`http://127.0.0.1:${PORT}/api/ping`)).json()) as { pid: number };
      const started = Date.now();
      const second = serve(dir);
      const [err, out, code] = await Promise.all([new Response(second.stderr).text(), new Response(second.stdout).text(), second.exited]);
      expect(Date.now() - started).toBeGreaterThanOrEqual(2000);
      expect(code).not.toBe(0);
      const said = `${out}${err}`;
      expect(said).toContain(`port ${PORT}`);
      expect(said).toMatch(new RegExp(`process ${ping.pid}\\b`));
      expect(await answers()).toBe(true);
      first.kill("SIGKILL");
      const t = Date.now();
      expect(await until(async () => !(await answers()), 1000)).toBe(true);
      expect(Date.now() - t).toBeLessThanOrEqual(1000);
      const third = serve(dir);
      try {
        expect(await until(answers, 15000)).toBe(true);
      } finally {
        third.kill("SIGKILL");
      }
    } finally {
      first.kill("SIGKILL");
    }
  }));
