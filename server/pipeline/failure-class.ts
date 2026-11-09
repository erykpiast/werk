// The class of one red pass, set from measured facts. See #build-failure-record.
// Pure: the first fact that fits decides, and the cause a builder names decides nothing.

export const FAILURE_CLASSES = [
  "infra",
  "env",
  "inherited",
  "silent",
  "dead",
  "conflict",
  "judge-defect",
  "person-gap",
  "looping",
  "judge",
  "code",
] as const;
export type FailureClass = (typeof FAILURE_CLASSES)[number];

/** The classes that cost a pass of the retry cap. See #build-retry-cap. */
export const COUNTED_CLASSES: readonly FailureClass[] = ["code", "judge", "looping"];

export const isCounted = (failureClass: string | undefined): boolean =>
  COUNTED_CLASSES.includes(failureClass as FailureClass);

/** The words an exhausted machine prints: no processes, memory, disk or ports. */
const RESOURCE_ERRORS = [
  /\bEMFILE\b/,
  /\bENFILE\b/,
  /\bENOMEM\b/,
  /\bENOSPC\b/,
  /\bEAGAIN\b/,
  /\bEADDRINUSE\b/,
  /Resource temporarily unavailable/i,
  /Cannot allocate memory/i,
  /No space left on device/i,
  /Too many open files/i,
  /Too many processes/i,
  /address already in use/i,
  /heap out of memory/i,
  /\bout of memory\b/i,
  /cannot fork/i,
  /fork failed/i,
  /no processes/i,
  /fork: .*(retry|unavailable)/i,
];

export function namesResourceError(output: string): boolean {
  return RESOURCE_ERRORS.some((pattern) => pattern.test(output));
}

export type FailureFacts = {
  /** The session wrote nothing for too long, or a tool call froze. */
  silent?: boolean;
  /** The session died with no result. */
  dead?: boolean;
  /** A check could not run. */
  infra?: boolean;
  /** The output of the red step, read for the error text of an exhausted machine. */
  output?: string;
  /** The ids of what was red. */
  red: string[];
  /** The ids that are red on the base commit too. */
  baseRed?: string[];
  /** A red check was masked by the base commit: a later failure of the pass is inherited. */
  masked?: boolean;
  /** The same red ids were red in another ticket's build within the hour. */
  elsewhere?: boolean;
  conflict?: boolean;
  judgeDefect?: boolean;
  personGap?: boolean;
  looping?: boolean;
  /** A grader or review finding failed the pass. */
  judge?: boolean;
  /** What the builder says caused it. It is kept and never read. */
  hint?: string;
};

export type FailureClassification = { class: FailureClass; hint?: string };

/** The class of a red pass: the first fact that fits, in the order of the card. */
export function classify(facts: FailureFacts): FailureClassification {
  const base = new Set(facts.baseRed ?? []);
  const inherited = facts.red.length > 0 && facts.red.every((id) => base.has(id));
  const fits = (): FailureClass => {
    if (facts.infra) return "infra";
    if (namesResourceError(facts.output ?? "")) return "env";
    if (inherited || facts.masked) return "inherited";
    if (facts.elsewhere) return "env";
    if (facts.dead) return "dead";
    if (facts.silent) return "silent";
    if (facts.conflict) return "conflict";
    if (facts.judgeDefect) return "judge-defect";
    if (facts.personGap) return "person-gap";
    if (facts.looping) return "looping";
    if (facts.judge) return "judge";
    return "code";
  };
  return { class: fits(), ...(facts.hint === undefined ? {} : { hint: facts.hint }) };
}

export type RedRecord = {
  ticket: string;
  red?: string[];
  at?: string;
};

export const ENV_WINDOW_MS = 60 * 60 * 1000;

const testKey = (ids: string[]): string =>
  [...new Set(ids.filter((id) => id.startsWith("test:")))].sort().join("\n");

/**
 * True when another ticket's build was red on the same tests within the last hour. Only test ids
 * count: check and judge-line ids are shared by every ticket. See #build-failure-record.
 */
export function redElsewhere(
  records: RedRecord[],
  own: { ticket: string; red: string[]; now: Date },
): boolean {
  const key = testKey(own.red);
  if (key === "") return false;
  return records.some((record) => {
    if (record.ticket === own.ticket || !record.red || record.at === undefined) return false;
    if (Math.abs(own.now.getTime() - Date.parse(record.at)) > ENV_WINDOW_MS) return false;
    return testKey(record.red) === key;
  });
}
