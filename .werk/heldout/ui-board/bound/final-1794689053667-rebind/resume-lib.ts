// Helpers of the held-out tests of ui-board/05: subtrees in chosen states, a server whose spawned runs use the scripted fake
// agent, and the boxes of the Resume and Restart… controls read in the page.
import type { Page } from "@playwright/test";
import { assert, browser, check, env, freePort, main, project, type Project, until } from "./lib";
import { livePid } from "./card-lib";

export { assert, browser, check, until, livePid, project };
export type { Project };

const stamp = { commit: "abc" };
const result = { type: "result", total_cost_usd: 0.1, usage: { input_tokens: 1, output_tokens: 1 } };

/** Adds a decided card under `parent` through the command line. */
export function decide(p: Project, id: string, parent: string) {
  const steps = [
    ["add", id, "--title", `Subtree ${id}`, "--why", "w", "--parent", parent, "--who", "me"],
    ["accept", id, "--actor", "you"],
    ["kill", id, "--form", "revisit"],
    ["status", id, "decided"],
  ];
  for (const argv of steps) {
    const r = p.run(...argv);
    if (r.code !== 0) throw new Error(`${argv.join(" ")}: ${r.err}${r.out}`);
  }
}

export const planned = (id: string, title: string) => ({ type: "ticket_planned", id, title, blocked_by: [], cards: {} });
export const moved = (id: string, to: string, reason?: string) => ({
  type: "ticket_moved",
  id,
  to,
  ...(reason ? { reason } : {}),
});
/** Events that take a ticket to done. */
export const toDone = (id: string) => [
  moved(id, "building"),
  moved(id, "merging"),
  { type: "ticket_merged", id, commit: "c1", base: "b1", red: [] },
  moved(id, "done"),
];
export const runStarted = (run: string, subtree: string, pid: number) => ({
  type: "run_started",
  run,
  subtree,
  pid,
  stamp,
});

/** A server on a port of the range; runs it spawns see the project's fake-agent script. */
export async function serve(p: Project) {
  const port = await freePort();
  const proc = Bun.spawn([process.execPath, main, "serve", "--dev", "--port", String(port)], {
    cwd: p.dir,
    env: env({ WERK_AGENT_SCRIPT: p.scriptPath }),
    stdout: "pipe",
    stderr: "pipe",
  });
  const url = `http://127.0.0.1:${port}`;
  await until(
    "the server",
    async () => {
      try {
        return (await fetch(`${url}/api/board`)).ok;
      } catch {
        return false;
      }
    },
    90000,
  );
  return {
    url,
    stop: async () => {
      proc.kill("SIGTERM");
      await Promise.race([proc.exited, Bun.sleep(5000)]);
      proc.kill("SIGKILL");
    },
  };
}

export async function withServer(body: (p: Project, url: string) => Promise<void>) {
  const p = project();
  const server = await serve(p);
  try {
    await body(p, server.url);
  } finally {
    await server.stop();
    p.done();
  }
}

export const mapCard = (page: Page, id: string) => page.locator(`[data-part="subtree-run"][data-where="hero"][data-subtree="${id}"]`);
export const planCardOf = (page: Page, id: string) => page.locator(`[data-plan-card="${id}"]`);

const boxOf = (loc: ReturnType<Page["locator"]>) => loc.evaluate((el) => {
  const r = el.getBoundingClientRect();
  return { x: r.x, y: r.y, w: r.width, h: r.height, r: r.right, b: r.bottom };
});

/** The controls are larger-Resume checks: widths of Resume and Restart… in one card. */
export async function resumeLarger(c: ReturnType<Page["locator"]>) {
  const a = await boxOf(c.locator('[data-action="resume"]'));
  const b = await boxOf(c.locator('[data-action="restart"]'));
  return { resume: a, restart: b, larger: a.w * a.h > b.w * b.h && a.w > b.w };
}

/** A script with three tickets for a plan of `app`, and idle builders so a run ends at once. */
export function threeTicketScript(cites: string, ticketText: (c: string) => string, spec: string) {
  const edit = (path: string, content: string) => ({ edit: { path, content } });
  const reply = [
    edit("tickets/01-a.md", ticketText(cites)),
    edit("tickets/02-b.md", ticketText(cites)),
    edit("tickets/03-c.md", ticketText(cites)),
    edit("answers.json", "[]"),
    edit("dropped.json", "[]"),
    { event: result },
  ];
  return {
    roles: {
      "ticket-writer": { replies: [reply, reply, reply] },
      "spec-writer": { replies: [[edit("spec.md", spec), edit("answers.json", "[]"), { event: result }]] },
      builder: { replies: Array.from({ length: 12 }, () => [{ event: result }]) },
    },
  };
}
