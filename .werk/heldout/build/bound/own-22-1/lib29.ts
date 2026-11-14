// Helpers of the held-out steps of build/29: a project with map cards, a ticket folder and a hand-made board.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openBoard } from "../server/board/store";
import { agents, makesFile, ticketText } from "./lib27";
import { type Ctx, git, setup, werk } from "./lib-bind";

export { boardEvents, cleanup, git, werk } from "./lib-bind";
export type { Ctx } from "./lib-bind";
export { runToEnd, spawnRun, until, sleeps } from "./lib27";

export const DEAD_PID = 2 ** 22 + 12345;
export const stamp = { commit: "abc" };

const decide = (c: Ctx, id: string, parent: string) => {
  for (const argv of [
    ["add", id, "--title", id, "--why", "w", "--parent", parent, "--who", "me"],
    ["accept", id, "--actor", "you"],
    ["kill", id, "--form", "revisit"],
    ["status", id, "decided"],
  ]) {
    const r = werk(c, ...argv);
    if (r.code !== 0) throw new Error(`${argv.join(" ")}: ${r.err}${r.out}`);
  }
};

/** A project whose map has billing (parent of invoices) and support, both under what. */
export async function project(prefix: string) {
  const c = await setup(prefix, {
    tickets: [],
    makefile: "test:\n\t@ls *.txt >/dev/null 2>&1 || (echo NOT_OK_YET; exit 1)\n",
  });
  agents(c, makesFile);
  decide(c, "billing", "what");
  decide(c, "invoices", "billing");
  decide(c, "support", "what");
  return c;
}

const story = "## User stories\n\n1. As a person, I want the thing\n";
export const planDir = (c: Ctx, subtree: string) => join(c.map, "plans", subtree);

/** Writes the files of a subtree's ticket folder: one file per number. */
export function writeFolder(c: Ctx, subtree: string, numbers: number[]) {
  const dir = join(planDir(c, subtree), "tickets");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(planDir(c, subtree), "spec.md"), story);
  for (const n of numbers) {
    const text = ticketText({ touches: `mod${subtree}${n}` }).replace("cites: a", `cites: ${subtree}`);
    writeFileSync(join(dir, `0${n}-ticket.md`), text);
  }
  return dir;
}

export const folderSnapshot = (dir: string) =>
  readdirSync(dir)
    .sort()
    .map((f) => `${f}:${readFileSync(join(dir, f), "utf8")}`)
    .join("\n--\n");

export type Ev = Record<string, unknown>;
export async function write(c: Ctx, ...events: Ev[]) {
  (await openBoard(c.map)).write(events);
}
export const planned = (subtree: string, n: number): Ev => ({
  type: "ticket_planned",
  id: `${subtree}/${n}`,
  title: `T${n}`,
});
export const moved = (id: string, to: string, extra: Ev = {}): Ev => ({ type: "ticket_moved", id, to, ...extra });
export const runStarted = (run: string, subtree: string, pid: number): Ev => ({
  type: "run_started",
  run,
  subtree,
  pid,
  stamp,
});
export const buildStarted = (build: string, id: string, pid: number): Ev => ({
  type: "build_started",
  build,
  id,
  pid,
  cap: 3,
  stamp,
});

/** Tickets of a subtree in the columns the steps name, with a build on each building or merging one. */
export async function fiveColumns(c: Ctx, subtree: string, withDone: boolean, pid: number) {
  const id = (n: number) => `${subtree}/${n}`;
  const evs: Ev[] = [1, 2, 3, 4].map((n) => planned(subtree, n));
  evs.push(
    moved(id(1), "building"),
    buildStarted("b1", id(1), pid),
    moved(id(2), "building"),
    moved(id(2), "merging"),
    buildStarted("b2", id(2), pid),
    moved(id(4), "blocked", { reason: "waits" }),
  );
  if (withDone) {
    evs.push(planned(subtree, 5), moved(id(5), "building"), moved(id(5), "merging"), moved(id(5), "done"));
  }
  await write(c, ...evs);
}

export const eventsOf = (c: Ctx) =>
  readFileSync(join(c.map, "board.jsonl"), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Record<string, any>);
export const branches = (c: Ctx) => git(c.target, "branch", "--list", "werk-ticket/*");
