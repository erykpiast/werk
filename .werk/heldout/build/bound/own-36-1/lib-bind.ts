// Shared helpers of the held-out tests that run a real build: a copy of $WERK_BASE as the project,
// a scratch target repository, and the fake agent that this checkout ships.
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadBoardEventTypes } from "../server/board/load-events";
import { openBoard } from "../server/board/store";
import { loadEventTypes } from "../server/map/load-events";

export const base = process.env.WERK_BASE as string;
export const root = join(import.meta.dirname, "..");
export const main = join(root, "server", "cli", "main.ts");
export const fakeBin = join(root, "test", "fake-bin");
export const made: string[] = [];
export const cleanup = () => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
};

export const TICKET = `title: Thing ticket
cites: a
blocked_by:
stories: 1
touches: thing

## What to build

Make ok.txt exist.

## Acceptance criteria

- [ ] ok.txt exists.

## Checks

- \`make test\`
`;

export const git = (cwd: string, ...args: string[]) => {
  const r = Bun.spawnSync(
    ["git", "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args],
    { cwd },
  );
  if (r.exitCode !== 0) throw new Error(r.stderr.toString());
  return r.stdout.toString();
};
export const result = (extra: Record<string, unknown> = {}) => ({
  type: "result",
  total_cost_usd: 0.25,
  usage: {
    input_tokens: 11,
    output_tokens: 7,
    cache_read_input_tokens: 5,
    cache_creation_input_tokens: 3,
  },
  ...extra,
});
export const okReply = (...steps: object[]) => [...steps, { event: result() }];
export const edit = (path: string, content: string) => ({ edit: { path, content } });

export type Ctx = {
  work: string;
  dir: string;
  map: string;
  target: string;
  script: string;
  env: Record<string, string>;
};

export function cleanEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined && k !== "WERK_ROLE" && k !== "WERK_DEV" && !k.startsWith("npm_"))
      env[k] = v;
  }
  return env;
}

/** A project (copy of the base), a target repository with a Makefile, and ticket app/1 on the board. */
export async function setup(
  prefix: string,
  opts: {
    builder?: object[][];
    makefile?: string;
    tickets?: string[];
    extraEnv?: Record<string, string>;
  } = {},
): Promise<Ctx> {
  await loadBoardEventTypes();
  await loadEventTypes();
  const work = realpathSync(mkdtempSync(join(tmpdir(), `werk-heldout-${prefix}-`)));
  made.push(work);
  const dir = join(work, "p");
  cpSync(base, dir, { recursive: true });
  const target = join(work, "target");
  mkdirSync(target);
  git(target, "init", "--quiet", "-b", "main");
  writeFileSync(join(target, "Makefile"), opts.makefile ?? "test:\n\t@test -f ok.txt\n");
  git(target, "add", "-A");
  git(target, "commit", "--quiet", "-m", "base");
  const script = join(work, "script.json");
  writeFileSync(
    script,
    JSON.stringify({
      roles: { builder: { replies: opts.builder ?? [okReply(edit("ok.txt", "yes\n"))] } },
    }),
  );
  const env = cleanEnv();
  env.PATH = `${fakeBin}:${process.env.PATH}`;
  env.WERK_AGENT_SCRIPT = script;
  env.WERK_GIT_PAUSE_MS = "1";
  Object.assign(env, opts.extraEnv ?? {});
  const c: Ctx = { work, dir, map: join(dir, ".werk"), target, script, env };
  const t = werk(c, "target", target);
  if (t.code !== 0) throw new Error(`target: ${t.err}${t.out}`);
  const board = await openBoard(c.map);
  const tickets = join(c.map, "plans", "app", "tickets");
  mkdirSync(tickets, { recursive: true });
  const ids = opts.tickets ?? ["app/1"];
  for (const [i, id] of ids.entries()) {
    board.write([{ type: "ticket_planned", id, title: "Thing ticket" }]);
    writeFileSync(join(tickets, `0${i + 1}-thing.md`), TICKET);
  }
  writeFileSync(
    join(c.map, "plans", "app", "spec.md"),
    "## User stories\n\n1. As a person, I want the thing\n",
  );
  return c;
}

export function werk(c: Ctx, ...argv: string[]) {
  const r = Bun.spawnSync([process.execPath, main, ...argv], { cwd: c.dir, env: c.env });
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
}

export const boardEvents = (c: Ctx) =>
  readFileSync(join(c.map, "board.jsonl"), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Record<string, any>);
export const pipelineText = (c: Ctx) => {
  try {
    return readFileSync(join(c.map, "pipeline.jsonl"), "utf8");
  } catch {
    return "";
  }
};
export const pipelineEvents = (c: Ctx) =>
  pipelineText(c)
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Record<string, any>);
export const launches = (c: Ctx) =>
  readFileSync(`${c.script}.launches.jsonl`, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Record<string, any>);
