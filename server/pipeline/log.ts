// The pipeline log of a project: one append-only file beside the decision log, and the untracked
// detail files beside it. See #ms-store and #ms-store-detail.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { foldPipeline, type PipelineFold, planPipelineWrite } from "./fold";

export const PIPELINE_FILE = "pipeline.jsonl";

/** The fixed folders of the detail files, beside the log. */
export const DETAIL_FOLDERS = { transcript: "transcripts", check: "checks" } as const;

/** The folder of the patches that a stamp keeps, beside the board. See #pipe-stamp. */
export const PATCH_FOLDER = "patches";

/** Ignore rules the first write adds when missing: the log stays tracked, the folders do not. */
const IGNORE_RULES = [
  `!${PIPELINE_FILE}`,
  ...Object.values(DETAIL_FOLDERS).map((folder) => `/${folder}/`),
  `/${PATCH_FOLDER}/`,
];

/** A write that the log's rules refuse. Nothing was appended. */
export class PipelineWriteRefused extends Error {}

export type PipelineEvent = { type: string } & Record<string, unknown>;

export type PipelineLog = {
  path: string;
  /** Folds the whole log from its first line. */
  read: () => PipelineFold;
  /** Appends all events or none; throws PipelineWriteRefused with the rule the first bad event breaks. */
  write: (events: PipelineEvent[]) => void;
  /** Writes a detail file and returns its name relative to the log's folder, for the ended event. */
  writeDetail: (kind: keyof typeof DETAIL_FOLDERS, name: string, text: string) => string;
};

/** Adds each missing ignore rule to the folder's ignore file, creating the file when there is none. */
export function ensureIgnoreRules(dir: string): void {
  const file = join(dir, ".gitignore");
  const text = existsSync(file) ? readFileSync(file, "utf8") : "";
  const have = new Set(text.split("\n").map((line) => line.trim()));
  const missing = IGNORE_RULES.filter((rule) => !have.has(rule));
  if (missing.length === 0) return;
  const lead = text === "" || text.endsWith("\n") ? "" : "\n";
  appendFileSync(file, `${lead}${missing.join("\n")}\n`);
}

/** The pipeline log in a map folder. */
export function openPipelineLog(dir: string): PipelineLog {
  const path = join(dir, PIPELINE_FILE);
  const text = () => (existsSync(path) ? readFileSync(path, "utf8") : "");
  return {
    path,
    read: () => foldPipeline(text()),
    write(events) {
      const current = text();
      const rule = planPipelineWrite(current, events);
      if (rule !== undefined) throw new PipelineWriteRefused(rule);
      if (events.length === 0) return;
      mkdirSync(dir, { recursive: true });
      ensureIgnoreRules(dir);
      const lead = current === "" || current.endsWith("\n") ? "" : "\n";
      appendFileSync(path, `${lead}${events.map((event) => JSON.stringify(event)).join("\n")}\n`);
    },
    writeDetail(kind, name, body) {
      const relative = join(DETAIL_FOLDERS[kind], name);
      const file = join(dir, relative);
      mkdirSync(dirname(file), { recursive: true });
      ensureIgnoreRules(dir);
      writeFileSync(file, body);
      return relative;
    },
  };
}
