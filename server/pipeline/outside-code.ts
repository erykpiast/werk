// Whether a build ended outside its code, and how often a ticket may end that way.
// See #build-watchdog. Pure: the loop reads how the build ended.
import { classifyFailure } from "./git-failure";

/** A ticket whose builds end outside its code this many times is parked as stuck. */
export const OUTSIDE_LIMIT = 3;

/** The words in the reason a build gives when its free passes reach their ceiling. */
export const FREE_CEILING_PREFIX = "free-pass ceiling";

/**
 * A build ends outside its code when its free passes reach their ceiling, or when git fails under
 * load. Any other end, a break on an error of its own included, is not outside.
 */
export function endedOutsideCode(ended: string | undefined, reason: string | undefined): boolean {
  if (reason === undefined) return false;
  // A build that died on its last free pass says "the build process died; free-pass ceiling: ...".
  if (ended === "capped") return reason.includes(FREE_CEILING_PREFIX);
  if (ended === "broken") return classifyFailure({ stderr: reason }) !== "other";
  return false;
}
