// The ticket stage of a plan: runs the ticket writer in the plan folder, checks the tickets it wrote,
// proposes its answers and places the tickets on the board. See #plan-stage, #plan-ticket-checks,
// #build-place-tickets and #agents-cli-plan. Every stop is a Stop with the message that names its cause.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { BoardState } from "../board/fold";
import { openBoard } from "../board/store";
import type { MapState } from "../map/fold";
import { proposeAnswers } from "../map/propose-answers";
import type { MapStore } from "../map/store";
import { LOG_FILE } from "../map/store";
import { cardVersions, versionOf } from "../ticket/card-version";
import { extendFiles } from "../ticket/extend";
import { checkFolder, type FolderChecks, failureLines } from "../ticket/folder-checks";
import { numbersOf, type Ticket, ticketNumber } from "../ticket/parse";
import { placeEvents } from "../ticket/place-plan";
import { type ExistingTicket, ticketPrompt } from "../ticket/plan-prompt";
import type { ScopeCard } from "../ticket/plan-scope";
import type { TicketFile } from "../ticket/renumber";
import { ticketShape } from "../ticket/shape";
import { parseAnswers, parseDropped } from "../ticket/writer-lists";
import { ANSWERS_FILE, planFolder, runWriter, SPEC_FILE, Stop, scopePrompt } from "./spec-stage";

export const TICKETS_FOLDER = "tickets";
export const DROPPED_FILE = "dropped.json";

/** How many times a fresh ticket writer may redo a badly shaped or failing set. See #plan-shape. */
const MAX_REWRITES = 2;

/** The shape problems of the tickets that have a number. */
function shapeProblems(tickets: Ticket[]): string[] {
  const shaped = tickets.flatMap((t) => {
    const number = ticketNumber(t.name);
    return number === undefined
      ? []
      : [{ number, blockedBy: numbersOf(t.header.blocked_by) ?? [] }];
  });
  return ticketShape(shaped).problems;
}

/** The make targets a ticket may name when the target has no Makefile to read them from. */
const DEFAULT_CHECKS = ["test", "typecheck", "lint"];

export type TicketStageInput = {
  subtree: string;
  map: MapStore;
  /** The spec stage's scope. */
  scope: ScopeCard[];
  spec: string;
  /** The id of the plan that places the tickets; each placed ticket records it. */
  plan?: string;
  /** Called with the name of the step that begins. */
  step?: (name: string) => void;
  /** Seconds. */
  timeout: number;
  /** Seconds. */
  silence: number;
  say: (line: string) => void;
};

export type TicketStageResult = {
  /** One line per failed check, own and set. */
  failures: string[];
  /** One line per ticket placed, left alone or kept off the board, and per dropped ticket. */
  report: string[];
};

/** The make targets that the target's Makefile names, or the default list. */
function checkTargets(target: string | undefined): string[] {
  const file = target === undefined ? undefined : join(target, "Makefile");
  if (file === undefined || !existsSync(file)) return DEFAULT_CHECKS;
  const names = [...readFileSync(file, "utf8").matchAll(/^([A-Za-z0-9][A-Za-z0-9_.-]*):(?!=)/gm)]
    .map((match) => match[1] as string)
    .filter((name) => name !== ".PHONY");
  return names.length === 0 ? DEFAULT_CHECKS : [...new Set(names)];
}

function existingTickets(folder: string, subtree: string, board: BoardState): ExistingTicket[] {
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .filter((file) => file.endsWith(".md"))
    .sort()
    .map((file) => {
      const n = ticketNumber(file);
      const held = n === undefined ? undefined : board.tickets.get(`${subtree}/${n}`);
      return {
        file,
        column: held?.column ?? "not on the board",
        archived: held?.archived ?? false,
        text: readFileSync(join(folder, file), "utf8"),
      };
    });
}

/** The number after the highest that the folder or the board holds for the subtree. */
function nextNumber(folder: string, subtree: string, board: BoardState): number {
  const numbers = existsSync(folder)
    ? readdirSync(folder)
        .map(ticketNumber)
        .filter((n): n is number => n !== undefined)
    : [];
  for (const id of board.tickets.keys()) {
    if (!id.startsWith(`${subtree}/`)) continue;
    const n = Number(id.slice(subtree.length + 1));
    if (Number.isInteger(n)) numbers.push(n);
  }
  return Math.max(0, ...numbers) + 1;
}

/** The ticket files of the folder, in file name order. */
function readFiles(folder: string): TicketFile[] {
  return readdirSync(folder)
    .filter((file) => file.endsWith(".md"))
    .sort()
    .map((name) => ({ name, text: readFileSync(join(folder, name), "utf8") }));
}

/** Leaves the folder holding exactly these files. */
function writeFiles(folder: string, files: TicketFile[]): void {
  const keep = new Set(files.map((f) => f.name));
  for (const { name } of readFiles(folder)) if (!keep.has(name)) rmSync(join(folder, name));
  for (const f of files) writeFileSync(join(folder, f.name), f.text);
}

/** Runs the ticket writer, checks and places its tickets. Throws Stop to stop the plan. */
export async function runTicketStage(input: TicketStageInput): Promise<TicketStageResult> {
  const { subtree, map: store, say } = input;
  const { map } = store.read();
  const board = (await openBoard(store.dir)).read().board;
  const { promptScope, index } = scopePrompt(map as MapState, input.scope);
  const mustCite = input.scope.filter((c) => c.tier === 1 && !c.built).map((c) => c.id);

  const planDir = planFolder(store.dir, subtree);
  const folder = join(planDir, TICKETS_FOLDER);
  mkdirSync(folder, { recursive: true });
  const answersPath = join(planDir, ANSWERS_FILE);
  const droppedPath = join(planDir, DROPPED_FILE);

  const read = (path: string) => (existsSync(path) ? readFileSync(path, "utf8") : undefined);
  // The files an earlier plan left, taken before the writer starts. See #plan-extend.
  const snapshot = readFiles(folder);
  const extended = [...board.tickets.keys()].some((id) => id.startsWith(`${subtree}/`));
  const extension: string[] = [];
  let problems: string[] = [];
  let attempt = 0;
  let answers: ReturnType<typeof parseAnswers>;
  let dropped: ReturnType<typeof parseDropped>;
  let checks: FolderChecks;
  for (;;) {
    attempt++;
    rmSync(answersPath, { force: true });
    rmSync(droppedPath, { force: true });
    const prompt = ticketPrompt({
      subtree,
      scope: promptScope,
      index,
      ...(board.target === undefined ? {} : { target: board.target }),
      outputFile: folder,
      answersFile: answersPath,
      droppedFile: droppedPath,
      spec: input.spec,
      ticketFolder: folder,
      existingTickets: existingTickets(folder, subtree, board),
      nextNumber: nextNumber(folder, subtree, board),
      mustCite,
      checks: checkTargets(board.target),
      ...(problems.length > 0 ? { problems } : {}),
    });

    say(`plan: ticket writer starts in ${planDir}`);
    await runWriter({
      role: "ticket-writer",
      folder: planDir,
      prompt,
      subtree,
      mapDir: store.dir,
      writes: [join(folder, "**"), answersPath, droppedPath],
      timeout: input.timeout,
      silence: input.silence,
    });

    answers = parseAnswers(read(answersPath));
    if (answers.error !== undefined) {
      throw new Stop(`plan: the ticket writer's answers: ${answers.error}`);
    }
    dropped = parseDropped(read(droppedPath));
    if (dropped.error !== undefined) {
      throw new Stop(`plan: the ticket writer's dropped list: ${dropped.error}`);
    }
    const known = store.read().map.nodes;
    for (const answer of answers.entries) {
      if (known.has(answer.id)) {
        throw new Stop(
          `plan: the answer id ${answer.id} exists in the map, so nothing is proposed`,
        );
      }
    }

    const check = () =>
      checkFolder(
        "plan",
        folder,
        join(planDir, SPEC_FILE),
        map as MapState,
        subtree,
        mustCite,
        board,
      );
    let result = check();
    if (typeof result === "string") throw new Stop(result);
    if (extended) {
      const applied = extendFiles({
        subtree,
        before: snapshot,
        after: readFiles(folder),
        board,
        failed: new Set(result.own.map((f) => f.ticket)),
      });
      writeFiles(folder, applied.files);
      extension.length = 0;
      extension.push(...applied.report);
      result = check();
      if (typeof result === "string") throw new Stop(result);
    }
    checks = result;
    problems = [...shapeProblems(checks.tickets), ...failureLines(checks)];
    if (problems.length === 0 || attempt > MAX_REWRITES) break;
    say(`plan: ${problems.length} problems, a fresh ticket writer rewrites (rewrite ${attempt})`);
  }

  let proposed: string[];
  try {
    proposed = proposeAnswers(store, answers.entries, subtree, "me");
  } catch (error) {
    throw new Stop(`plan: ${(error as Error).message}`);
  }
  say(`plan: ${proposed.length} answers proposed as ghost cards under ${subtree}`);

  input.step?.("placing the tickets");
  const boardStore = await openBoard(store.dir);
  const versions = cardVersions(readFileSync(join(store.dir, LOG_FILE), "utf8"));
  const placement = placeEvents({
    subtree,
    ...checks,
    board: boardStore.read().board,
    version: (card) => versionOf(versions, card),
    actor: "me",
    ...(input.plan === undefined ? {} : { plan: input.plan }),
  });
  boardStore.write(placement.events);
  // Only a ticket that is still ready or blocked is archived. See #plan-archive.
  const placed = boardStore.read().board;
  const archives = dropped.entries.flatMap((d) => {
    const id = `${subtree}/${d.ticket}`;
    const held = placed.tickets.get(id);
    const open = held && !held.archived && ["blocked", "ready"].includes(held.column);
    return open ? [{ id, reason: d.reason }] : [];
  });
  boardStore.write(
    archives.map((a) => ({ type: "ticket_archived", id: a.id, reason: a.reason, actor: "plan" })),
  );
  const report = [
    ...extension,
    ...placement.report,
    ...archives.map((a) => `dropped ${a.id}: ${a.reason}`),
  ];
  return { failures: failureLines(checks), report };
}
