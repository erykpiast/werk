// Reads a folder of ticket files and runs the own checks and the set checks on it.
// See #plan-ticket-checks. The ticket check and the place operation share it.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import type { BoardState } from "../board/fold";
import type { MapState } from "../map/fold";
import { type Failure, formatFailure } from "./failure";
import { ownChecks } from "./own-checks";
import { listOf, parseTicket, type Ticket, ticketNumber } from "./parse";
import { setChecks } from "./set-checks";
import { specStories } from "./spec";

/** The decided real cards of a subtree: the card itself and everything below it through refines links. */
export function decidedCards(map: MapState, root: string): string[] {
  const order = [root];
  for (let i = 0; i < order.length; i++) {
    for (const node of map.nodes.values()) {
      if (node.parent === order[i] && !order.includes(node.id)) order.push(node.id);
    }
  }
  return order.filter((id) => {
    const node = map.nodes.get(id);
    return node !== undefined && node.kind === "card" && !node.ghost && node.status === "decided";
  });
}

/** A given list of card ids without its proposed cards and unknown ids: neither has to be cited. */
export function realCards(map: MapState, ids: string[]): string[] {
  return ids.filter((id) => {
    const node = map.nodes.get(id);
    return node !== undefined && node.ghost !== true;
  });
}

/** The card ids of a cards flag, or undefined when the flag is absent. */
export function cardsFlag(value: unknown): string[] | undefined {
  return typeof value === "string" ? listOf(value) : undefined;
}

export type FolderChecks = {
  /** Every ticket file whose ticket is not archived, in file name order. */
  tickets: Ticket[];
  /** The tickets that passed their own checks. */
  passed: Ticket[];
  /** The failures of the own checks, which name one ticket each. */
  own: Failure[];
  /** The failures of the set checks. */
  set: Failure[];
  /** True when no spec was given, so the stories check did not run. */
  storiesSkipped: boolean;
};

/**
 * The checks of a folder, or the message of the broken call that kept them from running.
 * `cards` is the list of cards that must be cited; without it, the subtree's decided cards are.
 * A file whose ticket the board holds as archived stays in the folder and takes no part in the checks
 * (see #plan-archive); its number still counts as a known blocker.
 */
export function checkFolder(
  verb: string,
  folderArg: string,
  specArg: string | undefined,
  map: MapState,
  root: string,
  cards?: string[],
  board?: BoardState,
): FolderChecks | string {
  const folder = resolve(folderArg);
  if (!existsSync(folder) || !statSync(folder).isDirectory()) {
    return `${verb}: no folder ${folder}`;
  }
  let stories: number[] | undefined;
  if (specArg !== undefined) {
    const specPath = resolve(specArg);
    if (!existsSync(specPath) || !statSync(specPath).isFile()) {
      return `${verb}: no spec file ${specPath}`;
    }
    stories = specStories(readFileSync(specPath, "utf8"));
    if (stories === undefined) return `${verb}: the spec ${specPath} has no user stories heading`;
  }
  if (!map.nodes.has(root)) return `${verb}: no card ${root}`;

  const files = readdirSync(folder)
    .filter((file) => file.endsWith(".md"))
    .sort();
  const archived = new Set<number>();
  const tickets = files
    .map((file) => parseTicket(file, readFileSync(join(folder, file), "utf8")))
    .filter((t) => {
      const n = ticketNumber(t.name);
      if (n === undefined || !board?.tickets.get(`${root}/${n}`)?.archived) return true;
      archived.add(n);
      return false;
    });
  const numbered = new Map<number, number>();
  for (const t of tickets) {
    const n = ticketNumber(t.name);
    if (n !== undefined) numbered.set(n, (numbered.get(n) ?? 0) + 1);
  }

  const own: Failure[] = [];
  const passed: Ticket[] = [];
  for (const t of tickets) {
    const failures = ownChecks(t);
    const n = ticketNumber(t.name);
    if (n !== undefined && (numbered.get(n) ?? 0) > 1) {
      failures.push({
        ticket: t.name,
        check: "number",
        field: "file name",
        detail: `another ticket file has the number ${n}`,
      });
    }
    own.push(...failures);
    if (failures.length === 0) passed.push(t);
  }
  const mustCite = cards === undefined ? decidedCards(map, root) : realCards(map, cards);
  const set = setChecks({ tickets: passed, cards: mustCite, stories, archived: [...archived] });
  return { tickets, passed, own, set, storiesSkipped: stories === undefined };
}

/**
 * The subtree a ticket folder belongs to: the folder's own name, or its parent's name for the
 * `tickets` folder inside a plan folder.
 */
export function subtreeOfFolder(folderArg: string): string {
  const folder = resolve(folderArg);
  return basename(folder) === "tickets" ? basename(dirname(folder)) : basename(folder);
}

export function failureLines(checks: FolderChecks): string[] {
  return [...checks.own, ...checks.set].map(formatFailure);
}
