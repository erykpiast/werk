// Helpers of the held-out tests of ui-board/12: a project with planned tickets and ticket files, and a page on it.
// A ticket id is a subtree, a slash and a number, so T-24 is app/24, T-12 is app/12 and T-14 is app/14.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Project, project, startServer } from "./lib";

export { assert, browser, check, until } from "./lib";

export const file = (title: string, opts: { cites?: string; blocked?: string; touches?: string; criteria?: string[]; checks?: string[] } = {}) =>
  [
    `title: ${title}`,
    `cites: ${opts.cites ?? "ui-board"}`,
    `blocked_by: ${opts.blocked ?? ""}`,
    "stories: 1",
    `touches: ${opts.touches ?? "search module"}`,
    "",
    "## What to build",
    "",
    "Show the number of matches above the search list.",
    "",
    "## Acceptance criteria",
    "",
    ...(opts.criteria ?? ["A person sees the match count"]).map((c) => `- [ ] ${c}`),
    "",
    "## Checks",
    "",
    ...(opts.checks ?? ["make test"]).map((c) => `- \`${c}\``),
    "",
  ].join("\n");

export function writeTicketFile(p: Project, id: string, text: string) {
  const [subtree, n] = id.split("/");
  const dir = join(p.dir, ".werk", "plans", subtree as string, "tickets");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${String(n).padStart(2, "0")}-ticket.md`), text);
}

export function plan(p: Project, id: string, title: string, blockedBy: string[] = [], cards: Record<string, number> = {}) {
  p.append({ type: "ticket_planned", id, title, blocked_by: blockedBy, cards });
}

export const T24 = "The search list shows the number of matches";

/** T-24 (app/24) blocked by app/12 (building) and app/14 (ready), with files for all three. */
export function threeTickets(p: Project) {
  plan(p, "app/12", "Search index builds");
  plan(p, "app/14", "Search query parses");
  plan(p, "app/24", T24, ["app/12", "app/14"], { "ui-board": 1 });
  p.append({ type: "ticket_moved", id: "app/12", to: "building", reason: "go" });
  writeTicketFile(p, "app/12", file("Search index builds"));
  writeTicketFile(p, "app/14", file("Search query parses"));
  writeTicketFile(
    p,
    "app/24",
    file(T24, { cites: "ui-board", blocked: "app/12, app/14", touches: "search module, list view", criteria: ["The list shows a count", "The count updates"], checks: ["make test", "make lint"] }),
  );
}

export async function withServer(body: (p: Project, url: string) => Promise<void>) {
  const p = project();
  const server = await startServer(p);
  try {
    await body(p, server.url);
  } finally {
    await server.stop();
    p.done();
  }
}
