// Held-out test 03.3 of plan-stage/03: the drawer of an archived ticket, in a real browser.
// Run with bun: it starts this checkout's server on a port of the allowed range.
import { appendFileSync, cpSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "@playwright/test";

const root = resolve(import.meta.dirname, "..");
const main = join(root, "server", "cli", "main.ts");
const dir = mkdtempSync(join(tmpdir(), "werk-heldout-"));
cpSync(process.env.WERK_BASE as string, dir, { recursive: true });
const log = join(dir, ".werk", "board.jsonl");
const append = (...events: object[]) =>
  appendFileSync(log, `${events.map((e) => JSON.stringify(e)).join("\n")}\n`);
append(
  { type: "ticket_planned", id: "s/6", title: "Ticket six" },
  { type: "ticket_archived", id: "s/6", reason: "no spec asks for it", actor: "plan" },
);

const first = Number(process.env.WERK_PORT_FIRST);
const last = Number(process.env.WERK_PORT_LAST);
const free = async () => {
  for (let p = first + Math.floor(Math.random() * (last - first)); ; p = p >= last ? first : p + 1) {
    try {
      const s = Bun.listen({ hostname: "127.0.0.1", port: p, socket: { data() {} } });
      s.stop(true);
      return p;
    } catch {}
  }
};
const port = await free();
const server = Bun.spawn([process.execPath, main, "serve", "--dev", "--port", String(port)], {
  cwd: dir,
  stdio: ["ignore", "ignore", "ignore"],
});
let failure: unknown;
try {
  for (let i = 0; ; i++) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/board`)).ok) break;
    } catch {}
    if (i > 100) throw new Error("server did not start");
    await Bun.sleep(200);
  }
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${port}/board`);
  await page.locator('[data-ticket="s/6"]').click({ timeout: 8000 });
  const by = page.locator('[data-part="archived-by"]');
  await by.waitFor({ timeout: 10000 });
  const text = ((await by.textContent()) ?? "").trim();
  if (!/archived by plan\s*:\s*no spec asks for it/.test(text)) throw new Error(`drawer text: ${text}`);
  const r = Bun.spawnSync(
    [process.execPath, main, "ticket", "restore", "s/6", "--reason", "back"],
    { cwd: dir },
  );
  if (r.exitCode !== 0) throw new Error(`restore failed: ${r.stderr.toString()}`);
  // The board redraws from the log by itself; the drawer must lose the line.
  await by.waitFor({ state: "detached", timeout: 10000 });
  const body = (await page.locator('[data-part="drawer"]').textContent()) ?? "";
  if (body.includes("archived by") || body.includes("no spec asks for it")) {
    throw new Error(`drawer still shows archive: ${body}`);
  }
  await browser.close();
} catch (e) {
  failure = e;
} finally {
  server.kill();
}
if (failure) {
  console.error(failure);
  process.exit(1);
}
console.log("03.3 ok");
process.exit(0);
