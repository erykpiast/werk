// The map folder of a project: finding it, reading its log and appending to it. See #map-log.
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { dirname, join, parse } from "node:path";
import { type Event, type Folded, foldLog, planWrite } from "./fold";
import { loadEventTypes } from "./load-events";
import { tagSession } from "./session-tag";

export const MAP_FOLDER = ".werk";
export const LOG_FILE = "log.jsonl";

/** A write that a map rule refuses. Nothing was appended. */
export class WriteRefused extends Error {}

/** The map folder at the start folder or the nearest folder above it, or undefined. */
export function findMapDir(start: string): string | undefined {
  let dir = start;
  for (;;) {
    const candidate = join(dir, MAP_FOLDER);
    if (existsSync(join(candidate, LOG_FILE))) return candidate;
    const up = dirname(dir);
    if (up === dir || dir === parse(dir).root) return undefined;
    dir = up;
  }
}

export type MapStore = {
  dir: string;
  /** Folds the whole log from its first line. */
  read: () => Folded;
  /** Appends all events or none; throws WriteRefused with the rule the first bad event breaks. */
  write: (events: Event[]) => void;
};

export async function openStore(dir: string): Promise<MapStore> {
  await loadEventTypes();
  const logPath = join(dir, LOG_FILE);
  const text = () => (existsSync(logPath) ? readFileSync(logPath, "utf8") : "");
  return {
    dir,
    read: () => foldLog(text()),
    write(events) {
      events = tagSession(events, process.env.WERK_SESSION);
      const current = text();
      const plan = planWrite(current, events);
      if (!plan.ok) throw new WriteRefused(plan.rule);
      if (plan.lines.length === 0) return;
      const lead = current === "" || current.endsWith("\n") ? "" : "\n";
      appendFileSync(logPath, `${lead}${plan.lines.join("\n")}\n`);
    },
  };
}
