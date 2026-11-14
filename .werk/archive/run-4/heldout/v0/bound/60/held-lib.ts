import { expect } from "bun:test";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { werk } from "./bind-lib.ts";

export const both = (r: { out: string; err: string }) => `${r.out}${r.err}`;

/** Proposes a card, then the person accepts it. Fails the test at the accept when no accept operation exists. */
export async function realCard(dir: string, id: string, ...extra: string[]) {
  const add = await werk(dir, "add", id, "--title", extra[0] ?? `Title of ${id}`, ...extra.slice(1));
  expect(add.code).toBe(0);
  const acc = await werk(dir, "accept", id, "--actor", "you");
  if (acc.code !== 0) throw new Error(`the person cannot accept '${id}': exit ${acc.code}: ${both(acc).trim()}`);
}

export function withDir<T>(body: (dir: string) => Promise<T>): Promise<T> {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "werk-held-")));
  return body(dir).finally(() => rmSync(dir, { recursive: true, force: true }));
}

export async function werkIn(cwd: string, ...args: string[]) {
  return werk(cwd, ...args);
}

export function ticket(opts: { title?: string; cites?: string; blockedBy?: string; what?: string }): string {
  return `title: ${opts.title ?? "A ticket"}
cites: ${opts.cites ?? "map-reopen"}
blocked_by: ${opts.blockedBy ?? ""}
stories: 1
touches: login

## What to build
${opts.what ?? "The agent reopens a decided card and sees the mark."}

## Acceptance criteria
- The mark shows on the next card.

## Checks
- \`make test\`
`;
}

export function writeTickets(dir: string, files: Record<string, string>) {
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
}

/** Runs werk serve on a project in a free port and gives the base address and the page the browser gets. */
export async function withServer<T>(dir: string, body: (base: string, page: string) => Promise<T>): Promise<T> {
  const { MAIN } = await import("./bind-lib.ts");
  const port = 43000 + Math.floor(Math.random() * 2000);
  const child = Bun.spawn(["bun", MAIN, "serve", "--port", String(port)], { cwd: dir, stdout: "pipe", stderr: "pipe" });
  const base = `http://127.0.0.1:${port}`;
  try {
    let page = "";
    for (const end = Date.now() + 15000; Date.now() < end && !page; ) {
      page = await fetch(`${base}/`).then((r) => r.text(), () => "");
      if (!page) await Bun.sleep(50);
    }
    if (!page) throw new Error("werk serve did not answer");
    return await body(base, page);
  } finally {
    child.kill("SIGKILL");
  }
}

/** The page the person sees must have a chat pane with a composer. */
export function expectChatPane(page: string) {
  expect(page, "the served page has no chat pane with a composer").toMatch(/<textarea|data-chat|id="chat"/);
}
