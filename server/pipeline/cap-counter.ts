// The retry cap, the free-pass ceiling and the repeat rule, read from the pass records of a ticket.
// See #build-retry-cap and #build-no-progress. Pure: the records come from the board.
import { isCounted } from "./failure-class";
import { type Fingerprint, fingerprintKey } from "./fingerprint";

/** Red passes that cost nothing end one build at this many in a row. */
export const FREE_PASS_LIMIT = 6;

/** The ceiling in force: a whole number above 0 in the environment replaces the default, so a test can reach it cheaply. */
export function freePassLimit(env: Record<string, string | undefined> = process.env): number {
  const n = Number(env.WERK_FREE_PASS_LIMIT);
  return Number.isInteger(n) && n > 0 ? n : FREE_PASS_LIMIT;
}

/** One recorded pass of a ticket, in the order recorded. */
export type PassRecord = {
  build: string;
  result: string;
  class?: string;
  fingerprint?: Fingerprint;
  /** Set on a pass that an archive stopped. See #ms-fail. */
  stoppedBy?: string;
};

/** The last red pass of the records. A stopped pass is no evidence about the ticket, so it is never the last failure. */
export const lastFailure = (records: PassRecord[]): PassRecord | undefined =>
  records.filter((r) => r.result === "red" && r.stoppedBy === undefined).at(-1);

/** The red passes of the records that cost a pass of the cap. A pass with no class is not counted. */
export const countedPasses = (records: PassRecord[]): PassRecord[] =>
  records.filter((r) => r.result === "red" && isCounted(r.class));

/** Free red passes in a row at the end of one build. A counted red pass or a green pass breaks the row. */
export function freeInARow(records: PassRecord[], build: string): number {
  let free = 0;
  for (const record of records.filter((r) => r.build === build)) {
    if (record.result !== "red") free = 0;
    else free = isCounted(record.class) ? 0 : free + 1;
  }
  return free;
}

/** How many earlier counted failures share the fingerprint of the last counted failure. */
export function repeatsOf(records: PassRecord[]): number {
  const counted = countedPasses(records).filter((r) => r.fingerprint !== undefined);
  const last = counted[counted.length - 1];
  if (!last?.fingerprint) return 0;
  const key = fingerprintKey(last.fingerprint);
  return counted.slice(0, -1).filter((r) => r.fingerprint && fingerprintKey(r.fingerprint) === key)
    .length;
}

/** The ticket's passes across every build, and how many leading ones a person's reset left uncounted. */
export function ticketPasses(
  passLog: (PassRecord & { ticket: string })[],
  ticket: string,
  capResetAt = 0,
): { records: PassRecord[]; resetAfter: number } {
  const records = passLog.filter((p) => p.ticket === ticket);
  const resetAfter = passLog.slice(0, capResetAt).filter((p) => p.ticket === ticket).length;
  return { records, resetAfter };
}

export type Standing =
  | { stop: undefined; repeat: boolean }
  | { stop: "retry cap" | "free-pass ceiling" | "no progress"; repeat: boolean };

/**
 * Where a build stands after its latest pass. `records` are the ticket's passes across every build,
 * and `resetAfter` of them are spent before a person's reset. `build` names the build that just recorded its pass.
 */
export function standing(
  records: PassRecord[],
  build: string,
  cap: number,
  resetAfter = 0,
): Standing {
  const repeats = repeatsOf(records);
  const repeat = repeats === 1;
  if (repeats >= 2) return { stop: "no progress", repeat };
  if (countedPasses(records.slice(resetAfter)).length >= cap) return { stop: "retry cap", repeat };
  if (freeInARow(records, build) >= freePassLimit()) return { stop: "free-pass ceiling", repeat };
  return { stop: undefined, repeat };
}

/** The line the next brief carries when the last pass repeated an earlier one. */
export const REPEAT_WARNING =
  "This pass repeats an earlier pass: the same code and the same failure. Take a different approach.";
