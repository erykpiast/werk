// Helpers of the held-out tests of ui-board/01: ticket commands on a project copied from the base.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Project } from "./lib";
import { ticketText } from "./lib";

export { assert, check, project, SPEC, ticketText } from "./lib";

export const plan = (p: Project, id: string, title: string) =>
  p.append({ type: "ticket_planned", id, title, blocked_by: [], cards: {} });
export const moveTo = (p: Project, id: string, to: string, reason = "r") =>
  p.append({ type: "ticket_moved", id, to, reason, actor: "you" });
export const archive = (p: Project, id: string) =>
  p.append({ type: "ticket_archived", id, reason: "r", actor: "you" });
export const run = (p: Project, subtree: string) =>
  p.append({ type: "run_started", run: subtree, subtree, pid: 4242, stamp: { commit: "abc" } });

export function ticketFolder(p: Project, subtree: string, files: Record<string, string>, spec?: string) {
  const plan = join(p.dir, ".werk", "plans", subtree);
  const folder = join(plan, "tickets");
  mkdirSync(folder, { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, name), text);
  if (spec !== undefined) writeFileSync(join(plan, "spec.md"), spec);
  return folder;
}

export const lines = (s: string) => s.split("\n").filter((l) => l !== "");
