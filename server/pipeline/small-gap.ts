// Which failed grade lines are small, and whether a pass is the one that uses up the retry cap.
// See #build-grade-defer and #build-retry-cap. Pure: the lines and the pass records come from the caller.
import { countedPasses, type PassRecord } from "./cap-counter";
import { type GradedLine, PASS_SCORE } from "./grade";

/** The prefix of a contradiction line's id; the rest is the id of a decided card. */
export const CARD_LINE = "card:";

/**
 * A small gap is a failed contradiction line on a decided card, scored one point under a pass, that
 * no person must settle. A delivery line, the scope line, a regression, a lower score and a gap that
 * carries a decision are never small.
 */
export function isSmallGap(line: GradedLine): boolean {
  return (
    !line.pass &&
    line.id.startsWith(CARD_LINE) &&
    line.score === PASS_SCORE - 1 &&
    line.regression !== true &&
    line.decision === undefined
  );
}

/** True when at least one line failed and every failed line is a small gap. */
export function failsOnlySmall(lines: GradedLine[]): boolean {
  const failed = lines.filter((line) => !line.pass);
  return failed.length > 0 && failed.every(isSmallGap);
}

/**
 * True when one more counted failure uses up the cap: the counted passes after a person's reset,
 * plus the pass that is being judged, reach the cap.
 */
export function usesUpCap(records: PassRecord[], resetAfter: number, cap: number): boolean {
  return countedPasses(records.slice(resetAfter)).length + 1 >= cap;
}

/** The id of the card a contradiction line names. */
export const cardOfLine = (line: GradedLine): string => line.id.slice(CARD_LINE.length);
