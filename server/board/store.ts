// The board log of a project: an append-only file beside the decision log. See #pipe-board-log.
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Event } from "../map/fold";
import { tagSession } from "../map/session-tag";
import { WriteRefused } from "../map/store";
import { type BoardFolded, foldBoard, planBoardWrite } from "./fold";
import { loadBoardEventTypes } from "./load-events";

export const BOARD_FILE = "board.jsonl";

export type BoardStore = {
  path: string;
  /** Folds the whole log from its first line. */
  read: () => BoardFolded;
  /** Appends all events or none; throws WriteRefused with the rule the first bad event breaks. */
  write: (events: Event[]) => void;
};

/** The board log sits in the map folder, beside the decision log. */
export async function openBoard(mapDir: string): Promise<BoardStore> {
  await loadBoardEventTypes();
  const path = join(mapDir, BOARD_FILE);
  const text = () => (existsSync(path) ? readFileSync(path, "utf8") : "");
  return {
    path,
    read: () => foldBoard(text()),
    write(events) {
      events = tagSession(events, process.env.WERK_SESSION).map((event) => ({
        at: new Date().toISOString(),
        ...event,
      }));
      const current = text();
      const plan = planBoardWrite(current, events);
      if (!plan.ok) throw new WriteRefused(plan.rule);
      if (plan.lines.length === 0) return;
      const lead = current === "" || current.endsWith("\n") ? "" : "\n";
      appendFileSync(path, `${lead}${plan.lines.join("\n")}\n`);
    },
  };
}
